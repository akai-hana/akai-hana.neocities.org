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
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  escapeHtml,
  readArticle,
  renderEntry,
  renderFeed,
  renderIntro,
  renderSitemap,
  styleText,
} from './build-lib.mjs';

// Run from the repo root, even if the script was started somewhere else.
process.chdir(fileURLToPath(new URL('..', import.meta.url)));

// "numbered" sections list their entries as "Log #01", "Log #02"...
// instead of showing the date
const { sections, url = 'https://akai-hana.neocities.org' } = JSON.parse(
  await readFile('site.config.json', 'utf8'),
);

const template = await readFile('src/templates/section.html', 'utf8');

await rm('build', { recursive: true, force: true });
await cp('src/static', 'build', {
  recursive: true,
  // Copy the site files, but skip stray hidden files such as editor swap files
  // (while keeping .well-known, which Neocities/Discord needs).
  filter: (source) => {
    const name = basename(source);
    return name === '.well-known' || !name.startsWith('.');
  },
});

// The writing page uses the same Markdown parser as the build, so its
// in-box preview matches the published pages.
await cp('node_modules/marked/marked.min.js', 'build/marked.min.js');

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

const allEntries = [];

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
      entries.push(readArticle(basename(filename), fileText));
    }
  }

  // Oldest first. A shorter date like "2026" comes before "2026-03", and
  // entries with the same date are ordered by file name.
  entries.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.id !== b.id) return a.id < b.id ? -1 : 1;
    return 0;
  });

  for (const entry of entries) {
    allEntries.push({ ...entry, section, sectionTitle: title });
  }

  // Build the page, showing the newest entry first. The number of an entry
  // is its place in the oldest-first list.
  let entriesHtml = '';
  for (let i = 0; i < entries.length; i++) {
    entriesHtml = renderEntry(entries[i], i + 1, numbered) + entriesHtml;
  }
  if (entriesHtml === '') {
    entriesHtml = '<p class="placeholder">sorry, nothing here yet :p</p>';
  }

  // Fill the template in one pass, so inserted content can't accidentally be
  // scanned for another placeholder.
  const parts = {
    title: escapeHtml(title),
    intro: renderIntro(intro),
    entries: entriesHtml,
  };
  const page = template.replace(
    /\{\{(title|intro|entries)\}\}/g,
    (_, key) => parts[key],
  );

  await writeFile(`build/${section}.html`, page);
}

// Feed and sitemap entries are newest first.
allEntries.sort((a, b) => {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  if (a.id !== b.id) return a.id < b.id ? 1 : -1;
  return 0;
});
await writeFile('build/feed.xml', renderFeed(url, allEntries));
await writeFile('build/sitemap.xml', renderSitemap(url, sections));

// Style the text inside parentheses and quotes on every page, including the
// Markdown articles that were just rendered and the hand-written static pages.
const builtFiles = await readdir('build', { recursive: true });
for (const filename of builtFiles) {
  if (!filename.endsWith('.html') || filename.startsWith('.well-known')) continue;
  const path = `build/${filename}`;
  await writeFile(path, styleText(await readFile(path, 'utf8')));
}
