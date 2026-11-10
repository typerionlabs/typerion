import type {TextCell} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {prepareArticleText} from '#/readerPreparation.ts';
import {computeTextNoteReferenceId} from '#/textAnchors.ts';
import {fillTextTemplate} from '#/textTemplate.ts';
import type {ArticleCell} from '#/types/reader.ts';

/*
 * Tests.
 */

test('real prose determines cross-cell note and citation order, including after reuse and reorder', async () => {
  const first = prose('first', 'First [@b] [^later].\n\n[^early]: Early cites [@note].', {name: 'opening'});
  const second = prose('second', 'Second [@a] [^early].\n\n[^later]: Later.', {name: 'closing'});
  const references = '@misc{a,title={A}}\n@misc{b,title={B}}\n@misc{note,title={Note}}';
  const forward = await prepareArticleText({cells: [first, second], references, idPrefix: 'book'});
  const reversed = await prepareArticleText({
    cells: [second, first],
    references,
    idPrefix: 'book',
    previous: forward.templates
  });

  expect(forward.notebook.citations.map(({number, source}) => [number, source.key])).toEqual([
    [1, 'b'],
    [2, 'note'],
    [3, 'a']
  ]);
  expect([...forward.notebook.marks.notes]).toEqual([
    ['later', 1],
    ['early', 2]
  ]);
  expect(reversed.notebook.citations.map(({number, source}) => [number, source.key])).toEqual([
    [1, 'a'],
    [2, 'b'],
    [3, 'note']
  ]);
  expect([...reversed.notebook.marks.notes]).toEqual([
    ['early', 1],
    ['later', 2]
  ]);
  expect(reversed.templates.get('first')).toBe(forward.templates.get('first'));
  expect(forward.notebook.marks.noteOwners?.get('later')).toEqual({
    anchorPrefix: 'second',
    definitionIndex: 0
  });
  const target = computeTextNoteReferenceId('first', 1, 1, 'book');
  expect(forward.notebook.marks.noteBacklinks?.get('later')).toEqual([
    {targetId: target, label: 'Back to note 1, reference 1'}
  ]);
  const html = [first, second]
    .map(({id}) => {
      const template = forward.templates.get(id);
      if (template === undefined) {
        throw new Error(`Missing prepared text for ${id}.`);
      }
      return fillTextTemplate(template, undefined, forward.notebook.marks, [], id);
    })
    .join('');
  expect(html).toContain(`id="${target}"`);
  expect(html).toContain(`href="#${target}"`);
});

test('hidden and code-only Markdown retain their citations and shared note definitions', async () => {
  const hidden = prose('hidden', '[@hidden] [^own]\n\n[^own]: Own.\n\n[^shared]: Shared.', {read: []});
  const codeOnly = prose('codeOnly', '[@codeOnly]', {read: ['code']});
  const visible = prose('visible', '[@visible] [^shared]');
  const result = await prepareArticleText({
    cells: [hidden, codeOnly, visible],
    references:
      '@misc{hidden,title={Hidden}}\n@misc{codeOnly,title={Code only}}\n@misc{visible,title={Visible}}'
  });

  expect(result.notebook.citations.map(({source}) => source.key)).toEqual(['hidden', 'codeOnly', 'visible']);
  expect([...result.notebook.marks.notes]).toEqual([
    ['own', 1],
    ['shared', 2]
  ]);
  expect(result.notebook.marks.noteOwners?.get('shared')).toEqual({
    anchorPrefix: 'hidden',
    definitionIndex: 1
  });
  expect(result.notebook.referenceProblems).toEqual([]);
  expect(result.notebook.cells.get('visible')?.problems).toEqual([]);
});

test('reuse requires both the stable cell ID and exact source, not the author name', async () => {
  const one = prose('one', 'Same source.');
  const two = prose('two', 'Original source.');
  const retired = prose('retired', 'Removed source.');
  const changedKind = prose('changedKind', '[@notProse]');
  const initial = await prepareArticleText({cells: [one, two, retired, changedKind], references: ''});
  const script: ArticleCell = {...changedKind, cell: {...changedKind.cell, language: 'ts'}};
  const next = await prepareArticleText({
    cells: [
      prose('one', one.cell.source, {name: 'renamed'}),
      prose('two', 'Original source.\n'),
      prose('newId', one.cell.source),
      script
    ],
    references: '',
    previous: initial.templates
  });

  expect([...next.templates.keys()]).toEqual(['one', 'two', 'newId']);
  expect(next.templates.get('one')).toBe(initial.templates.get('one'));
  expect(next.templates.get('two')).not.toBe(initial.templates.get('two'));
  expect(next.templates.get('two')?.source).toBe('Original source.\n');
  expect(next.templates.get('newId')).not.toBe(initial.templates.get('one'));
  expect(next.notebook.cells.has('changedKind')).toBe(false);
  expect(next.notebook.cells.has('retired')).toBe(false);
  expect(next.notebook.cells.get('two')?.source).toBe('Original source.\n');
});

test('reference changes recompute source-bound diagnostics without rerendering unchanged prose', async () => {
  const cell = prose('row', 'Line\n[@wanted] [^gone]');
  const references = '@misc{unused,title={Unused}}\n@misc{broken,year={2026}}';
  const initial = await prepareArticleText({cells: [cell], references});
  const resolved = await prepareArticleText({
    cells: [cell],
    references: '@misc{wanted,title={Now available}}',
    previous: initial.templates
  });

  expect(initial.notebook.cells.get('row')).toMatchObject({
    source: cell.cell.source,
    problems: [
      {code: 'missing-source', from: 7, to: 13, line: 2, column: 3},
      {code: 'missing-note', from: 15, to: 22, line: 2, column: 11}
    ]
  });
  expect(initial.notebook.referenceProblems).toMatchObject([
    {code: 'unused-source', from: 6, to: 12, line: 1, column: 7},
    {code: 'invalid-reference', from: 35, to: 41, line: 2, column: 7}
  ]);
  expect(resolved.templates.get('row')).toBe(initial.templates.get('row'));
  expect(resolved.notebook.citations[0]?.source).toMatchObject({key: 'wanted', title: 'Now available'});
  expect(resolved.notebook.cells.get('row')?.problems.map(problem => problem.code)).toEqual(['missing-note']);
  expect(resolved.notebook.referenceProblems).toEqual([]);
});

test('Node preparation renders real math and trusted slots without a DOM or live evaluation', async () => {
  expect(typeof window).toBe('undefined');
  expect(typeof document).toBe('undefined');
  const source =
    'Live ${(() => {throw new Error("must not run")})()} and $x^2$.\n\n```dot\ndigraph { a -> b }\n```';
  const result = await prepareArticleText({cells: [prose('ssr', source)], references: ''});
  const template = result.templates.get('ssr');
  if (template === undefined) {
    throw new Error('Missing SSR template.');
  }
  const html = fillTextTemplate(template, undefined, result.notebook.marks, [], 'ssr');
  expect(template.expressions).toEqual(['(() => {throw new Error("must not run")})()']);
  expect(template.formulas).toHaveLength(1);
  expect(template.formulas[0]?.html).toContain('katex');
  expect(template.slots.find(slot => 'diagram' in slot)).toMatchObject({diagram: {language: 'dot'}});
  expect(html).toContain('data-pending="true"');
  expect(html).toContain('Drawing diagram…');
  expect(typeof window).toBe('undefined');
  expect(typeof document).toBe('undefined');
});

test('new article preparation keeps a malformed formula readable without an editing-mode stale drawing', async () => {
  const initial = await prepareArticleText({cells: [prose('math', '$x$')], references: ''});
  const broken = await prepareArticleText({
    cells: [prose('math', '$\\frac{a$')],
    references: '',
    previous: initial.templates
  });
  const template = broken.templates.get('math');
  expect(template?.slots).toContainEqual({formulaError: '$\\frac{a$'});
  expect(template?.formulas).toEqual([null]);
});

/*
 * Helpers.
 */

function prose(id: string, source: string, fields: Partial<TextCell> = {}): ArticleCell {
  return {
    id,
    cell: {
      name: id,
      language: 'md',
      source,
      read: undefined,
      classes: [],
      attributes: [],
      shell: undefined,
      ...fields
    }
  };
}
