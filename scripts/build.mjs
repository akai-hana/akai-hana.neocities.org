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

// Read the articles of every section first. They live in year folders
// (src/articles/blog/2026/...), so the folder is read recursively.
// A section can be empty (or not created yet), in which case its folder
// doesn't exist; treat that as having no articles instead of failing.
const sectionsWithEntries = [];
for (const section of sections) {
  const entries = [];
  const dir = `src/articles/${section.id}`;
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

  sectionsWithEntries.push({ ...section, entries });
}

// Only sections that actually have articles get a page and a tab. That way
// empty sections are not deployed, and a section whose articles were all
// deleted disappears from the site (the deploy cleanup removes its old page).
// write.html still lists every configured section, so the first article of
// a new section can still be published.
const filledSections = sectionsWithEntries.filter((s) => s.entries.length > 0);

// Fill in the parts of the static pages that depend on the sections
const tabsHtml = filledSections
  .map((s) => `<a class="pixel-sm tab" href="${s.id}.html">${escapeHtml(s.tab)}</a>`)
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

for (const { id: section, title, numbered, entries } of filledSections) {
  // Build the page, showing the newest entry first. The number of an entry
  // is its place in the oldest-first list.
  let entriesHtml = '';
  for (let i = 0; i < entries.length; i++) {
    entriesHtml = renderEntry(entries[i], i + 1, numbered) + entriesHtml;
  }

  // (A function is used for the replacement, so that a "$" in an article
  // isn't mistaken for a special pattern.)
  const page = template
    .replaceAll('{{title}}', () => escapeHtml(title))
    .replace('{{entries}}', () => entriesHtml);

  await writeFile(`build/${section}.html`, page);
}
