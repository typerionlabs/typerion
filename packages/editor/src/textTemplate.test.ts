import {expect, it} from 'vitest';

import {computeTextMarkId, computeTextNoteReferenceId} from '#/textAnchors.ts';
import {renderTextTemplate} from '#/textRendering.ts';
import {fillTextTemplate} from '#/textTemplate.ts';

/*
 * Tests.
 */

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

it('creates local note backlinks only for actual anchors, not references flattened into image alt text', async () => {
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
  const backlinks = [...rendered.querySelectorAll<HTMLAnchorElement>('a.note-backlink')];
  expect(backlinks).toHaveLength(1);
  for (const backlink of backlinks) {
    const href = backlink.getAttribute('href') ?? '';
    expect(href).toBe('#plot-note-ref-1-2');
    expect(rendered.getElementById(decodeURIComponent(href.slice(1)))).toBe(references[0]);
  }
});

it('keeps return links in prose without putting them inside a trailing code block', async () => {
  const template = await renderTextTemplate('See [^n].\n\n[^n]: A note with *emphasis*.');
  const marks = {citations: new Map<string, number>(), notes: new Map([['n', 1]])};
  const rendered = new DOMParser().parseFromString(fillTextTemplate(template, undefined, marks), 'text/html');
  const paragraph = rendered.querySelector('ol.notes > li > p');
  expect(paragraph?.textContent).toBe('A note with emphasis. ↩');
  expect(paragraph?.querySelector('a.note-backlink')?.getAttribute('href')).toBe(
    `#${rendered.querySelector('a.note-reference')?.id}`
  );
  const codeNote = await renderTextTemplate('See [^n].\n\n[^n]: A paragraph.\n```text\nLiteral block\n```');
  const code = new DOMParser().parseFromString(fillTextTemplate(codeNote, undefined, marks), 'text/html');
  expect(code.querySelector('ol.notes pre')?.textContent).toBe('Literal block\n');
  expect(code.querySelector('ol.notes > li > a.note-backlink')?.previousElementSibling?.tagName).toBe('PRE');
});

it('emits one globally owned note definition while backlinks reach the real references in both cells', async () => {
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
  expect(backlinks).toHaveLength(2);
  for (const [index, backlink] of backlinks.entries()) {
    const targetId = decodeURIComponent(backlink.getAttribute('href')?.slice(1) ?? '');
    expect(targetId).toBe(targets[index]);
    expect(rendered.getElementById(targetId)?.classList.contains('note-reference')).toBe(true);
  }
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
