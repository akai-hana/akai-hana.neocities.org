import { marked } from 'marked';

export function escapeHtml(text) {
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

export function splitTextUnits(text) {
  // Keep entities such as "&quot;" together, so a quote stays one unit
  return text.match(/&(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);|[\s\S]/g) || [];
}

export function collectTextRanges(units, start, end) {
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

export function renderRun(items) {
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

export function styleText(html) {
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
export function showDate(date) {
  if (date === '') return '????-??-??';
  if (date.length === 4) return `${date}-??-??`;
  if (date.length === 7) return `${date}-??`;
  return date;
}

const renderer = new marked.Renderer();
// Raw HTML in Markdown is shown as text instead of being inserted into the page.
renderer.html = ({ text }) => escapeHtml(text);

export function readArticle(filename, fileText) {
  const lines = fileText.split('\n');

  // line 0 is "---", line 1 is the title, line 2 is the date, line 3 is "---"
  const title = lines[1].replace('title:', '').trim();
  const date = lines[2].replace('date:', '').trim();
  const text = lines.slice(4).join('\n');

  return {
    id: filename.replace('.md', ''),
    title: title,
    date: date,
    html: marked.parse(text, { renderer }),
  };
}

export function renderIntro(intro) {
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

export function renderEntry(entry, number, numbered) {
  const dateText = showDate(entry.date);
  const dateHtml = entry.date === '' ? dateText : `<time datetime="${entry.date}">${dateText}</time>`;
  const listLabel = numbered ? `Log #${String(number).padStart(2, '0')}` : dateHtml;

  return `
        <article class="entry" id="${escapeHtml(entry.id)}">
          <h2 class="pixel-sm"><a href="#${encodeURIComponent(entry.id)}">${escapeHtml(entry.title)}</a></h2>
          <p class="label entry-date entry-list-meta">${listLabel}</p>

          <div class="entry-text">
            <p class="label entry-date">${dateHtml}</p>
${entry.html}
          </div>
        </article>`;
}

export function escapeXml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

// Atom and sitemap dates need a full timestamp. Partial article dates use
// the start of their known period; undated entries get the epoch so the
// feed still has a valid value.
export function atomDate(date) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return `${date}T00:00:00Z`;
  if (/^\d{4}-\d{2}$/.test(date)) return `${date}-01T00:00:00Z`;
  if (/^\d{4}$/.test(date)) return `${date}-01-01T00:00:00Z`;
  return '1970-01-01T00:00:00Z';
}

export function renderFeed(url, entries) {
  const base = url.replace(/\/+$/, '');
  const updated = entries.length > 0 ? atomDate(entries[0].date) : '1970-01-01T00:00:00Z';
  const items = entries
    .map((entry) => {
      const link = `${base}/${encodeURIComponent(entry.section)}.html#${encodeURIComponent(entry.id)}`;
      return `
  <entry>
    <title>${escapeXml(entry.title)}</title>
    <link rel="alternate" href="${escapeXml(link)}"/>
    <id>${escapeXml(link)}</id>
    <updated>${atomDate(entry.date)}</updated>
    <category term="${escapeXml(entry.sectionTitle)}"/>
    <content type="html">${escapeXml(entry.html.trim())}</content>
  </entry>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>akai_hana's little corner</title>
  <subtitle>Dreams, diary, and articles from akai_hana.</subtitle>
  <link rel="self" href="${escapeXml(base)}/feed.xml"/>
  <link rel="alternate" href="${escapeXml(base)}/"/>
  <id>${escapeXml(base)}/</id>
  <updated>${updated}</updated>
  <author>
    <name>akai_hana</name>
  </author>${items}
</feed>
`;
}

export function renderSitemap(url, sections) {
  const base = url.replace(/\/+$/, '');
  const paths = ['', 'guestbook.html', ...sections.map((s) => `${s.id}.html`)];
  const urls = paths
    .map((path) => `  <url>\n    <loc>${escapeXml(`${base}/${path}`)}</loc>\n  </url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}
