// Builds the site into build/:
//   - everything in src/static/ is copied as it is
//   - each section listed in site.config.json (dreams, diary, blog...) gets
//     its own page, made from the articles in src/articles/<section>/<year>/
//     and the template in src/templates/section.html
//   - the section tabs of index.html and the section list of write.html are
//     generated from site.config.json too
//
// An article is a Markdown file that starts with a header like this:
//
//   ---
//   title: My title
//   date: 2026-12-04
//   ---
//
//   The text of the article...
//
// The date can also be just a year ("2026"), a year and month ("2026-12"),
// or empty if it is unknown.

import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { marked } from 'marked';

// "numbered" sections list their entries as "Log #01", "Log #02"...
// instead of showing the date
const { sections } = JSON.parse(await readFile('site.config.json', 'utf8'));

function escapeHtml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// Text inside parentheses is shown in italics and secondary color; text
// inside double quotes is secondary color and bold. This is applied to the
// built HTML, after Markdown is rendered, so it also works when the text
// inside the parentheses contains other markup (such as a link or italics).
//
// The HTML doesn't need to be valid to be understood here: tags and comments
// are copied through untouched, and the visible text is scanned. Text inside
// code (and script/style) is left alone, and parentheses don't match across
// block elements such as paragraphs.
const skippedTags = new Set(['script', 'style', 'title', 'textarea', 'code', 'pre', 'kbd', 'samp']);
const blockTags = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'br', 'caption', 'dd',
  'details', 'dialog', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure',
  'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header',
  'hr', 'html', 'legend', 'li', 'main', 'nav', 'ol', 'option', 'p', 'section',
  'select', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr',
  'ul',
]);

function splitTextUnits(text) {
  // Keep entities such as "&quot;" together, so a quote stays one unit
  return text.match(/&(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);|[\s\S]/g) || [];
}

function collectTextRanges(units, start, end) {
  const ranges = [];
  let i = start;

  while (i < end) {
    const unit = units[i];

    if (unit.isOpenParen) {
      let depth = 0;
      let close = -1;
      for (let j = i; j < end; j++) {
        if (units[j].isOpenParen) depth++;
        if (units[j].isCloseParen) {
          depth--;
          if (depth === 0) {
            close = j;
            break;
          }
        }
      }
      if (close !== -1) {
        ranges.push({ start: i, end: close, className: 'paren' });
        ranges.push(...collectTextRanges(units, i + 1, close));
        i = close + 1;
        continue;
      }
    } else if (unit.isQuote) {
      let close = -1;
      for (let j = i + 1; j < end; j++) {
        if (units[j].isQuote) {
          close = j;
          break;
        }
      }
      if (close !== -1) {
        ranges.push({ start: i, end: close, className: 'quote' });
        ranges.push(...collectTextRanges(units, i + 1, close));
        i = close + 1;
        continue;
      }
    }

    i++;
  }

  return ranges;
}

function renderRun(items) {
  const units = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.type !== 'text') continue;

    units.push({
      itemIndex: i,
      isOpenParen: item.raw === '(',
      isCloseParen: item.raw === ')',
      isQuote: item.raw === '"' || item.raw === '&quot;',
    });
  }

  const ranges = collectTextRanges(units, 0, units.length);
  const opensAt = new Map();
  const closesAt = new Map();

  const addRange = (map, index, range) => {
    if (!map.has(index)) map.set(index, []);
    map.get(index).push(range);
  };

  for (const range of ranges) {
    addRange(opensAt, units[range.start].itemIndex, range);
    addRange(closesAt, units[range.end].itemIndex, range);
  }

  let html = '';
  for (let i = 0; i < items.length; i++) {
    // Outer spans open first and close last, so ranges are sorted by length
    const opens = opensAt.get(i);
    if (opens) {
      opens.sort((a, b) => b.end - a.end);
      for (const range of opens) html += `<span class="${range.className}">`;
    }

    html += items[i].raw;

    const closes = closesAt.get(i);
    if (closes) {
      closes.sort((a, b) => a.start - b.start);
      for (const range of closes) html += '</span>';
    }
  }

  return html;
}

function styleText(html) {
  const tagPattern = /<!--[\s\S]*?-->|<![^>]*>|<\/?[A-Za-z][^>]*>/g;
  const skipStack = [];
  let output = '';
  let run = [];
  let lastIndex = 0;

  const flushRun = () => {
    if (run.length === 0) return;
    output += renderRun(run);
    run = [];
  };

  const addText = (text) => {
    if (skipStack.length > 0) {
      flushRun();
      output += text;
      return;
    }

    for (const raw of splitTextUnits(text)) {
      run.push({ type: 'text', raw: raw });
    }
  };

  for (const match of html.matchAll(tagPattern)) {
    addText(html.slice(lastIndex, match.index));
    const tag = match[0];
    lastIndex = match.index + tag.length;

    if (tag.startsWith('<!--') || tag.startsWith('<!')) {
      flushRun();
      output += tag;
      continue;
    }

    const nameMatch = tag.match(/^<\/?\s*([A-Za-z][A-Za-z0-9-]*)/);
    const name = nameMatch ? nameMatch[1].toLowerCase() : '';
    const closing = tag.startsWith('</');
    const selfClosing = /\/\s*>$/.test(tag);

    if (skipStack.length > 0) {
      // Inside script/style/code...: only the matching closing tag gets out
      output += tag;
      if (closing && name === skipStack[skipStack.length - 1]) {
        skipStack.pop();
      } else if (!closing && !selfClosing && skippedTags.has(name)) {
        skipStack.push(name);
      }
    } else if (!closing && !selfClosing && skippedTags.has(name)) {
      flushRun();
      output += tag;
      skipStack.push(name);
    } else if (blockTags.has(name)) {
      flushRun();
      output += tag;
    } else {
      run.push({ type: 'html', raw: tag });
    }
  }

  addText(html.slice(lastIndex));
  flushRun();

  return output;
}

// Dates are written with ?? for the parts we don't know
function showDate(date) {
  if (date === '') return '????-??-??';
  if (date.length === 4) return `${date}-??-??`;
  if (date.length === 7) return `${date}-??`;
  return date;
}

function readArticle(filename, fileText) {
  const lines = fileText.split('\n');

  // line 0 is "---", line 1 is the title, line 2 is the date, line 3 is "---"
  const title = lines[1].replace('title:', '').trim();
  const date = lines[2].replace('date:', '').trim();
  const text = lines.slice(4).join('\n');

  return {
    id: filename.replace('.md', ''),
    title: title,
    date: date,
    html: marked.parse(text),
  };
}

function renderIntro(intro) {
  if (!intro || intro.length === 0) return '';

  const paragraphs = intro
    .map((text) => `          <p>${escapeHtml(text)}</p>`)
    .join('\n');

  return `<div class="intro">
${paragraphs}
        </div>

        <hr>
`;
}

function renderEntry(entry, number, numbered) {
  const dateText = showDate(entry.date);
  const dateHtml = entry.date === '' ? dateText : `<time datetime="${entry.date}">${dateText}</time>`;
  const listLabel = numbered ? `Log #${String(number).padStart(2, '0')}` : dateHtml;

  return `
        <article class="entry" id="${entry.id}">
          <h2 class="pixel-sm"><a href="#${entry.id}">${escapeHtml(entry.title)}</a></h2>
          <p class="label entry-date entry-list-meta">${listLabel}</p>

          <div class="entry-text">
            <p class="label entry-date">${dateHtml}</p>
${entry.html}
          </div>
        </article>`;
}

const template = await readFile('src/templates/section.html', 'utf8');

await rm('build', { recursive: true, force: true });
await cp('src/static', 'build', { recursive: true });

// Fill in the parts of the static pages that depend on the sections
const tabsHtml = sections
  .map((s) => {
    const label = s.label
      ? `\n              <span class="psyche-label">[${escapeHtml(s.label)}]</span>`
      : '';
    return `<div class="tab-item">
              <a class="pixel-sm tab" href="${s.id}.html">${escapeHtml(s.tab)}</a>${label}
            </div>`;
  })
  .join('\n            ');
const optionsHtml = sections
  .map((s) => `<option value="${s.id}">${escapeHtml(s.option)}</option>`)
  .join('\n              ');

for (const [file, marker, html] of [
  ['index.html', '<!-- {{section-tabs}} -->', tabsHtml],
  ['write.html', '<!-- {{section-options}} -->', optionsHtml],
]) {
  const page = await readFile(`build/${file}`, 'utf8');
  await writeFile(`build/${file}`, page.replace(marker, () => html));
}

for (const { id: section, title, numbered, intro } of sections) {
  // Read every article of this section. They live in year folders
  // (src/articles/blog/2026/...), so the folder is read recursively.
  // A section can be empty (or not created yet), in which case its folder
  // doesn't exist; treat that as having no articles instead of failing.
  const entries = [];
  const dir = `src/articles/${section}`;
  let filenames = [];
  try {
    filenames = await readdir(dir, { recursive: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  for (const filename of filenames) {
    if (filename.endsWith('.md')) {
      const fileText = await readFile(`${dir}/${filename}`, 'utf8');
      // "2026/2026-12-04-title.md" -> id "2026-12-04-title"
      entries.push(readArticle(filename.split('/').pop(), fileText));
    }
  }

  // Oldest first. A shorter date like "2026" comes before "2026-03", and
  // entries with the same date are ordered by file name (so by creation time).
  entries.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.id.localeCompare(b.id);
  });

  // Build the page, showing the newest entry first. The number of an entry
  // is its place in the oldest-first list.
  let entriesHtml = '';
  for (let i = 0; i < entries.length; i++) {
    entriesHtml = renderEntry(entries[i], i + 1, numbered) + entriesHtml;
  }
  if (entriesHtml === '') {
    entriesHtml = '<p class="placeholder">sorry, nothing here yet :p</p>';
  }

  // (A function is used for the replacement, so that a "$" in an article
  // isn't mistaken for a special pattern.)
  const page = template
    .replaceAll('{{title}}', () => escapeHtml(title))
    .replace('{{intro}}', () => renderIntro(intro))
    .replace('{{entries}}', () => entriesHtml);

  await writeFile(`build/${section}.html`, page);
}

// Style the text inside parentheses and quotes on every page, including the
// Markdown articles that were just rendered and the hand-written static pages.
const builtFiles = await readdir('build', { recursive: true });
for (const filename of builtFiles) {
  if (!filename.endsWith('.html')) continue;
  const path = `build/${filename}`;
  await writeFile(path, styleText(await readFile(path, 'utf8')));
}
