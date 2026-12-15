import '#/index.css';
import {computeTextMarkId, computeTextNoteReferenceId} from '@typerionlabs/format/text-targets';
import {hoverMouse} from '@typerionlabs/ui/testing/pointer';
import {expect, it} from 'vitest';

import {renderTextTemplate} from '#/textRendering.ts';
import {fillTextTemplate, openOtherOriginLinks} from '#/textTemplate.ts';

/*
 * Constants.
 */

const PAGE_ORIGIN = 'https://app.example';

/*
 * Tests.
 */

it('opens only links to another origin in a new tab, drawn and spoken as a new-tab link', async () => {
  const template = await renderTextTemplate(
    [
      '[Guide](https://other.example/guide?a=1&b=2), [About](https://app.example/about),',
      '[Licenses](/licenses), [Mail](mailto:milo@example.com) and [Top](#top).'
    ].join(' ')
  );
  const root = document.createElement('div');
  root.innerHTML = openOtherOriginLinks(fillTextTemplate(template), PAGE_ORIGIN);
  const links = [...root.querySelectorAll('a')];
  const [guide, ...others] = links;
  expect(guide?.getAttribute('href')).toBe('https://other.example/guide?a=1&b=2');
  expect(guide?.getAttribute('target')).toBe('_blank');
  expect(guide?.getAttribute('rel')).toBe('noopener noreferrer');
  expect(guide?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(guide?.textContent).toBe('Guide\u00a0 (opens in a new tab)');
  const shown = others.map(link => [
    link.textContent,
    link.hasAttribute('target'),
    link.querySelector('svg')
  ]);
  expect(shown).toEqual([
    ['About', false, null],
    ['Licenses', false, null],
    ['Mail', false, null],
    ['Top', false, null]
  ]);
});

it("thickens a prose link's underline under a hovering mouse", async () => {
  const template = await renderTextTemplate('[Guide](https://other.example/guide)');
  const root = document.createElement('div');
  root.dataset.textProse = '';
  root.innerHTML = fillTextTemplate(template);
  document.body.append(root);
  const link = root.querySelector('a')!;
  expect(getComputedStyle(link).textDecorationThickness).not.toBe('2px');
  await hoverMouse(link);
  expect(getComputedStyle(link).textDecorationThickness).toBe('2px');
  root.remove();
});

it('shows pending, first failure and stale failure as readable output with escaped diagnostics', async () => {
  const template = await renderTextTemplate('```dot\ndigraph { a -> b }\n```');
  expect(fillTextTemplate(template)).toContain('Drawing diagram…');
  const failed = fillTextTemplate(template, undefined, undefined, [
    {drawing: {problem: '<script>bad</script>'}, isStale: false}
  ]);
  expect(failed).toContain('&lt;script&gt;bad&lt;/script&gt;');
  expect(failed).not.toContain('<script>');
  const stale = fillTextTemplate(template, undefined, undefined, [
    {drawing: {svg: '<svg viewBox="0 0 1 1"></svg>'}, isStale: true, problem: 'New source is invalid'}
  ]);
  expect(stale).toContain('data-state="stale"');
  expect(stale).toContain('New source is invalid');
  expect(stale).not.toContain('<svg');
});

it('reserves a known drawing size before its image can load', async () => {
  const template = await renderTextTemplate('```dot\ndigraph { a -> b }\n```');
  const root = document.createElement('div');
  root.dataset.textProse = '';
  root.innerHTML = fillTextTemplate(template, undefined, undefined, [
    {
      drawing: {
        svg: '<svg width="160" height="80" viewBox="0 0 160 80"><rect width="999" height="999"/></svg>'
      },
      isStale: false
    }
  ]);
  const image = root.querySelector('img')!;
  image.removeAttribute('src');
  document.body.append(root);
  try {
    const box = image.getBoundingClientRect();
    expect(box.width).toBe(160);
    expect(box.height).toBe(80);
  } finally {
    root.remove();
  }
});

it('keeps notebook-scoped backlinks as escaped fragments rather than another external URL channel', async () => {
  const template = await renderTextTemplate('See [@paper] [^n].\n\n[^n]: A shared note.');
  const html = fillTextTemplate(
    template,
    undefined,
    {
      idPrefix: 'notebook-one',
      citations: new Map([['paper', 1]]),
      notes: new Map([['n', 2]]),
      noteBacklinks: new Map([['n', [{targetId: 'https://example.com/"><script>', label: 'Back <script>'}]]])
    },
    [],
    'introduction'
  );
  expect(html).toContain('href="#notebook-one-source-1"');
  expect(html).toContain('href="#notebook-one-note-2"');
  expect(html).toContain('id="notebook-one-introduction-note-ref-2-1"');
  expect(html).toContain('href="#https%3A%2F%2Fexample.com%2F%22%3E%3Cscript%3E"');
  expect(html).toContain('aria-label="Back &lt;script&gt;"');
  expect(html).not.toContain('href="https://');
  expect(html).not.toContain('<script>');
});

it('keeps exact citation keys as inert metadata while preserving reader anchor targets', async () => {
  const key = 'paper&#34x<tag>x';
  const template = await renderTextTemplate(`See [@${key}].`);
  const html = fillTextTemplate(template, undefined, {
    idPrefix: 'book',
    citations: new Map([[key, 1]]),
    notes: new Map()
  });
  const document = new DOMParser().parseFromString(html, 'text/html');
  const citation = document.querySelector('a.citation');
  expect(citation?.getAttribute('data-citation-key')).toBe(key);
  expect(citation?.getAttribute('href')).toBe('#book-source-1');
  expect(citation?.getAttribute('data-text-target')).toBe('book-source-1');
  expect(document.querySelector('tag')).toBeNull();
});

it('keeps adjacent notes quiet without turning image-alt references into anchors', async () => {
  const source =
    '![Chart [^n]](data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7)\n\nSee [^n].\n\n[^n]: Explanation.';
  const template = await renderTextTemplate(source);
  const html = fillTextTemplate(
    template,
    undefined,
    {citations: new Map(), notes: new Map([['n', 1]])},
    [],
    'plot'
  );
  const rendered = new DOMParser().parseFromString(html, 'text/html');
  const references = [...rendered.querySelectorAll<HTMLAnchorElement>('a.note-reference')];
  expect(rendered.querySelector('img')?.getAttribute('alt')).toBe('Chart [^n]');
  expect(references.map(reference => reference.id)).toEqual(['plot-note-ref-1-2']);
  expect(rendered.querySelector('a.note-backlink')).toBeNull();
});

it('keeps separate note-list returns in prose and outside trailing code blocks', async () => {
  const template = await renderTextTemplate('See [^n].\n\n[^n]: A note with *emphasis*.');
  const marks = {citations: new Map<string, number>(), notes: new Map([['n', 1]])};
  const rendered = new DOMParser().parseFromString(
    fillTextTemplate(template, undefined, marks, [], 'text', 'notes'),
    'text/html'
  );
  const paragraph = rendered.querySelector('ol.notes > li > p');
  const backlink = rendered.querySelector('a.note-backlink');
  expect(backlink?.parentElement).toBe(paragraph);
  expect(backlink?.getAttribute('href')).toBe('#text-note-ref-1-1');
  const codeNote = await renderTextTemplate('See [^n].\n\n[^n]: A paragraph.\n```text\nLiteral block\n```');
  const code = new DOMParser().parseFromString(
    fillTextTemplate(codeNote, undefined, marks, [], 'text', 'notes'),
    'text/html'
  );
  expect(code.querySelector('ol.notes pre')?.textContent).toBe('Literal block\n');
  expect(code.querySelector('ol.notes > li > a.note-backlink')?.previousElementSibling?.tagName).toBe('PRE');
});

it('emits one owned note and returns only to references in distant cells', async () => {
  const first = await renderTextTemplate('First [^n].\n\n[^n]: The winning note cites [@winner].');
  const second = await renderTextTemplate('Second [^n].\n\n[^n]: The losing note cites [@loser].');
  const idPrefix = 'book';
  const targets = ['first', 'second'].map(prefix => computeTextNoteReferenceId(prefix, 1, 1, idPrefix));
  const marks = {
    idPrefix,
    citations: new Map([['winner', 1]]),
    notes: new Map([['n', 1]]),
    noteOwners: new Map([['n', {anchorPrefix: 'first', definitionIndex: 0}]]),
    noteBacklinks: new Map([
      ['n', targets.map((targetId, index) => ({targetId, label: `Back ${index + 1}`}))]
    ])
  };
  const html =
    fillTextTemplate(first, undefined, marks, [], 'first') +
    fillTextTemplate(second, undefined, marks, [], 'second');
  const rendered = new DOMParser().parseFromString(html, 'text/html');
  expect(rendered.querySelectorAll('li[id]')).toHaveLength(1);
  expect(rendered.getElementById(computeTextMarkId('note', 1, idPrefix))?.textContent).toContain(
    'winning note'
  );
  expect(html).not.toContain('losing note');
  expect(html).not.toContain('@loser');
  const backlinks = [...rendered.querySelectorAll('a.note-backlink')];
  expect(backlinks.map(backlink => backlink.getAttribute('href'))).toEqual([`#${targets[1]}`]);
  expect(rendered.getElementById(targets[1]!)?.classList.contains('note-reference')).toBe(true);
  expect(second.marks).toMatchObject([
    {kind: 'note-reference', id: 'n'},
    {kind: 'note-definition', definitionIndex: 0},
    {kind: 'citation', citation: {key: 'loser'}, withinNote: 0}
  ]);
});

it('defaults to the first local definition and honors the explicit globally selected definition index', async () => {
  const template = await renderTextTemplate('[^n]: First definition.\n\n[^n]: Second definition.');
  const marks = {citations: new Map<string, number>(), notes: new Map([['n', 1]])};
  const local = fillTextTemplate(template, undefined, marks);
  expect(local).toContain('First definition.');
  expect(local).not.toContain('Second definition.');
  const selected = fillTextTemplate(
    template,
    undefined,
    {
      ...marks,
      noteOwners: new Map([['n', {anchorPrefix: 'cell', definitionIndex: 1}]])
    },
    [],
    'cell'
  );
  expect(selected).toContain('Second definition.');
  expect(selected).not.toContain('First definition.');
});
