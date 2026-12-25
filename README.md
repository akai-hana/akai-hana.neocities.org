# akai-hana.neocities.org

Static site, built from Markdown and deployed to Neocities by GitHub Actions.

## Layout

```
src/
  articles/<section>/<year>/YYYY-MM-DD-title.md   the content
  static/                                         copied to the site as it is
  templates/section.html                          layout of blog/diary/dreams pages
scripts/build.mjs                                 builds src/ into build/
scripts/build-lib.mjs                             rendering helpers used by the build
scripts/dev.mjs                                   local dev server
scripts/build.test.mjs                            tests for the rendering helpers
site.config.json                                  the list of sections and site URL
build/                                            generated, not committed
```

The build also writes `build/feed.xml` (Atom feed) and `build/sitemap.xml`.

## Commands

- `npm run build` builds the site into `build/`.
- `npm test` runs the rendering helper tests.
- `npm run dev` builds, serves `build/` with live reload, and rebuilds when
  anything in `src/`, `scripts/`, or `site.config.json` changes.

Pull requests run the tests and build check in CI, but only pushes to `main`
deploy to Neocities.

## Publishing

Open `/write.html`, write the article and press Publish. The editor shows
Markdown formatting as you type; text is stored as Markdown and committed to
`src/articles/<section>/<year>/<date>-<title>.md` through the GitHub API,
then CI rebuilds and deploys the site (about a minute).

It needs a fine-grained GitHub token for this repo only, with
"Contents: read and write". The token is stored in the browser only when
"Remember token on this device" is enabled (it is on by default).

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
from that file. A section can also have a `label` shown under its home-page
tab and an `intro` list of paragraphs, which is shown in a box above its
entries.

## Guestbook

`src/static/guestbook.html` is a hand-written page linked from the home-page
footer. It uses the hosted guestbook backend at `https://tools.blackpiratex.com`
(owner username `akai_hana`) through its public JSON API:

- `GET /api/entries?user=akai_hana` loads the public entries.
- `POST /api/entries` signs anonymously with a message and optional name. Blank
  names are sent and displayed as `anon`; visitors need no account.
- Moderation, deletion, and settings are available from
  `https://tools.blackpiratex.com/dashboard`.

The backend account's email is `akaihanatsundeee@proton.me`. Its login details
are kept out of the repo in the ignored `.guestbook-credentials` file. Password
reset on the service currently requires Telegram, which is not configured, so
keep that file safe.
