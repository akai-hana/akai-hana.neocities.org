import test from 'node:test';
import assert from 'node:assert/strict';
import {
  atomDate,
  escapeHtml,
  escapeXml,
  readArticle,
  renderEntry,
  renderFeed,
  renderIntro,
  renderSitemap,
  showDate,
  styleText,
} from './build-lib.mjs';

test('escapeHtml escapes HTML special characters', () => {
  assert.equal(
    escapeHtml('<a href="x">&</a>'),
    '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;',
  );
});

test('showDate fills in unknown parts of a date', () => {
  assert.equal(showDate(''), '????-??-??');
  assert.equal(showDate('2026'), '2026-??-??');
  assert.equal(showDate('2026-12'), '2026-12-??');
  assert.equal(showDate('2026-12-04'), '2026-12-04');
});

test('styleText wraps parentheses and quotes', () => {
  assert.equal(
    styleText('plain (aside) and "quote"'),
    'plain <span class="paren">(aside)</span> and <span class="quote">"quote"</span>',
  );
});

test('styleText nests parentheses and keeps inline tags inside spans', () => {
  assert.equal(
    styleText('(outer (inner))'),
    '<span class="paren">(outer <span class="paren">(inner)</span>)</span>',
  );
  assert.equal(
    styleText('(see <a href="#">here</a>)'),
    '<span class="paren">(see <a href="#">here</a>)</span>',
  );
});

test('styleText leaves code and block-crossing text alone', () => {
  assert.equal(
    styleText('<code>(x)</code> (y)'),
    '<code>(x)</code> <span class="paren">(y)</span>',
  );
  assert.equal(
    styleText('<p>(one</p><p>two)</p>'),
    '<p>(one</p><p>two)</p>',
  );
});

test('styleText treats &quot; entities as quotes', () => {
  assert.equal(
    styleText('&quot;hi&quot;'),
    '<span class="quote">&quot;hi&quot;</span>',
  );
});

test('readArticle reads the header and escapes raw HTML in Markdown', () => {
  const article = readArticle(
    '2026-12-04-test.md',
    [
      '---',
      'title: My <Title>',
      'date: 2026-12-04',
      '---',
      '',
      'Hello *world* <script>alert(1)</script>',
    ].join('\n'),
  );

  assert.equal(article.id, '2026-12-04-test');
  assert.equal(article.title, 'My <Title>');
  assert.equal(article.date, '2026-12-04');
  assert.match(article.html, /<em>world<\/em>/);
  assert.ok(!article.html.includes('<script>'));
  assert.ok(article.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('renderIntro escapes paragraphs and handles empty intros', () => {
  assert.equal(renderIntro([]), '');
  assert.equal(renderIntro(undefined), '');
  assert.match(renderIntro(['a < b']), /<p>a &lt; b<\/p>/);
});

test('renderEntry escapes ids/titles and shows dates or log numbers', () => {
  const normal = renderEntry(
    {
      id: 'a b"c',
      title: 'Hi & <there>',
      date: '2026-12-04',
      html: '<p>Body</p>',
    },
    1,
    false,
  );
  assert.match(normal, /id="a b&quot;c"/);
  assert.match(normal, /href="#a%20b%22c"/);
  assert.match(normal, /Hi &amp; &lt;there&gt;/);
  assert.match(normal, /<time datetime="2026-12-04">2026-12-04<\/time>/);
  assert.match(normal, /<p>Body<\/p>/);

  const numbered = renderEntry(
    { id: 'entry', title: 'Title', date: '', html: '<p>Body</p>' },
    3,
    true,
  );
  assert.match(numbered, /Log #03/);
  assert.doesNotMatch(numbered, /<time/);
  assert.match(numbered, /\?\?\?\?-\?\?-\?\?/);
});

test('escapeXml escapes XML special characters', () => {
  assert.equal(
    escapeXml(`<&>"'`),
    '&lt;&amp;&gt;&quot;&apos;',
  );
});

test('atomDate fills in partial and missing dates', () => {
  assert.equal(atomDate('2026-12-04'), '2026-12-04T00:00:00Z');
  assert.equal(atomDate('2026-12'), '2026-12-01T00:00:00Z');
  assert.equal(atomDate('2026'), '2026-01-01T00:00:00Z');
  assert.equal(atomDate(''), '1970-01-01T00:00:00Z');
});

test('renderFeed writes Atom entries with links, categories, and escaped content', () => {
  const feed = renderFeed('https://example.com/', [
    {
      id: '2026-12-04-a b',
      section: 'dreams',
      sectionTitle: 'Dreams & <stuff>',
      title: 'Title <one>',
      date: '2026-12-04',
      html: '<p>(hi) & "there"</p>',
    },
  ]);

  assert.match(feed, /<link rel="self" href="https:\/\/example\.com\/feed\.xml"\/>/);
  assert.match(feed, /<updated>2026-12-04T00:00:00Z<\/updated>/);
  assert.match(feed, /<title>Title &lt;one&gt;<\/title>/);
  assert.match(feed, /<link rel="alternate" href="https:\/\/example\.com\/dreams\.html#2026-12-04-a%20b"\/>/);
  assert.match(feed, /<category term="Dreams &amp; &lt;stuff&gt;"\/>/);
  assert.match(feed, /<content type="html">&lt;p&gt;\(hi\) &amp; &quot;there&quot;&lt;\/p&gt;<\/content>/);
});

test('renderFeed handles an empty feed with the epoch timestamp', () => {
  const feed = renderFeed('https://example.com', []);
  assert.match(feed, /<updated>1970-01-01T00:00:00Z<\/updated>/);
  assert.doesNotMatch(feed, /<entry>/);
});

test('renderSitemap lists index, guestbook, and section pages', () => {
  const sitemap = renderSitemap('https://example.com/', [
    { id: 'dreams' },
    { id: 'diary' },
  ]);
  assert.match(sitemap, /<loc>https:\/\/example\.com\/<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/example\.com\/guestbook\.html<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/example\.com\/dreams\.html<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/example\.com\/diary\.html<\/loc>/);
});
