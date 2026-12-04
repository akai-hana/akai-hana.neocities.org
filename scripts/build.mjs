// Builds the site into dist/:
//   - everything in public/ is copied as it is
//   - each section (dreams, diary, blog) gets its own page, made from the
//     articles in articles/<section>/ and the template in templates/section.html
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
const sections = {
  dreams: { title: 'Dream journal', numbered: true },
  diary: { title: 'Diary', numbered: false },
  blog: { title: 'Blog', numbered: false },
};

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

const template = await readFile('templates/section.html', 'utf8');

await rm('dist', { recursive: true, force: true });
await cp('public', 'dist', { recursive: true });

for (const [section, { title, numbered }] of Object.entries(sections)) {
  // Read every article of this section
  const entries = [];
  const filenames = await readdir(`articles/${section}`);
  for (const filename of filenames) {
    if (filename.endsWith('.md')) {
      const fileText = await readFile(`articles/${section}/${filename}`, 'utf8');
      entries.push(readArticle(filename, fileText));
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
    .replace('{{entries}}', () => entriesHtml);

  await writeFile(`dist/${section}.html`, page);
}
