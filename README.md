# akai-hana.neocities.org

Static site, built from Markdown and deployed to Neocities by GitHub Actions.

## Layout

```
src/
  articles/<section>/<year>/YYYY-MM-DD-title.md   the content
  static/                                         copied to the site as it is
  templates/section.html                          layout of blog/diary/dreams pages
scripts/build.mjs                                 builds src/ into build/
site.config.json                                  the list of sections
build/                                            generated, not committed
```

## Commands

- `npm run build` builds the site into `build/`.
- `npm run dev` builds, serves `build/` with live reload, and rebuilds when
  anything in `src/` or `site.config.json` changes.

## Publishing

Open `/write.html`, write the article and press Publish. It commits
`src/articles/<section>/<year>/<date>-<title>.md` to GitHub through the API,
then CI rebuilds and deploys the site (about a minute).

It needs a fine-grained GitHub token for this repo only, with
"Contents: read and write". The token is stored in the browser only.

## Articles

```
---
title: My title
date: 2026-12-04
---

Text in Markdown...
```

The date can also be `2026`, `2026-12`, or empty (the file then goes in
`undated/` and starts with `undated-`).

## Adding a section

Add an entry to `site.config.json` and create `src/articles/<id>/`.
The tabs on the home page and the dropdown in `write.html` are generated
from that file.

A section only gets a page (and a tab) once it has at least one article.
Empty sections are not deployed, and if all articles of a section are
deleted its page is removed from Neocities by the deploy cleanup. The
dropdown in `write.html` still lists every configured section, so you can
publish the first article of a new section.
