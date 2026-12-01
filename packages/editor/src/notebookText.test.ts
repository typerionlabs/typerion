import {computeNotebookText} from '@typerionlabs/format/notebook-text';
import type {NotebookTextCell} from '@typerionlabs/format/notebook-text';
import {parseBibtex} from '@typerionlabs/format/references';
import {computeTextMarkId, computeTextNoteReferenceId} from '@typerionlabs/format/text-targets';
import {expect, test} from 'vitest';

import {renderTextTemplate} from '#/textRendering.ts';
import {fillTextTemplate} from '#/textTemplate.ts';

/*
 * Tests.
 */

test('first use across cell boundaries controls both number sequences after a reorder', async () => {
  const first = await prepareCell('first', '[@b] [^later]\n\n[^early]: First.');
  const second = await prepareCell('second', '[@a] [@b] [^early]\n\n[^later]: Later.');
  const references = readReferences('@misc{a,title={A}}\n@misc{b,title={B}}');
  const forward = computeNotebookText({cells: [first, second], references});
  const reversed = computeNotebookText({cells: [second, first], references});

  expect(forward.citations.map(citation => [citation.number, citation.source.key])).toEqual([
    [1, 'b'],
    [2, 'a']
  ]);
  expect([...forward.marks.notes]).toEqual([
    ['later', 1],
    ['early', 2]
  ]);
  expect(reversed.citations.map(citation => [citation.number, citation.source.key])).toEqual([
    [1, 'a'],
    [2, 'b']
  ]);
  expect([...reversed.marks.notes]).toEqual([
    ['early', 1],
    ['later', 2]
  ]);
});

test('first definitions within and across cells own the target and losing bodies contribute nothing', async () => {
  const first = await prepareCell('first', '[^n]\n\n[^n]: [@winner]\n\n[^n]: [@hidden] [^ghost]');
  const second = await prepareCell('second', '[^n]\n\n[^n]: [@other] [^missing]');
  const references = readReferences(
    '@misc{winner,title={Winner}}\n@misc{hidden,title={Hidden}}\n@misc{other,title={Other}}'
  );
  const result = computeNotebookText({cells: [first, second], references, idPrefix: 'book'});

  expect(result.marks.noteOwners?.get('n')).toEqual({anchorPrefix: 'first', definitionIndex: 0});
  expect(result.citations.map(citation => citation.source.key)).toEqual(['winner']);
  expect(result.cells.get('first')?.problems.map(problem => problem.code)).toEqual(['duplicate-note']);
  expect(result.cells.get('second')?.problems.map(problem => problem.code)).toEqual(['duplicate-note']);
  expect(result.referenceProblems.map(problem => problem.code)).toEqual(['unused-source', 'unused-source']);
  const duplicate = first.marks.find(mark => mark.kind === 'note-definition' && mark.definitionIndex === 1);
  expect(duplicate?.kind).toBe('note-definition');
  if (duplicate?.kind === 'note-definition') {
    expect(result.cells.get('first')?.problems[0]).toMatchObject({
      from: duplicate.idFrom,
      to: duplicate.idTo
    });
  }
});

test('ownership itself follows row order, rather than a process-wide identity cache', async () => {
  const first = await prepareCell('first', '[^n]\n\n[^n]: [@a]');
  const second = await prepareCell('second', '[^n]\n\n[^n]: [@b]');
  const references = readReferences('@misc{a,title={A}}\n@misc{b,title={B}}');
  const forward = computeNotebookText({cells: [first, second], references});
  const reversed = computeNotebookText({cells: [second, first], references});
  expect(forward.marks.noteOwners?.get('n')?.anchorPrefix).toBe('first');
  expect(forward.citations.map(citation => citation.source.key)).toEqual(['a']);
  expect(reversed.marks.noteOwners?.get('n')?.anchorPrefix).toBe('second');
  expect(reversed.citations.map(citation => citation.source.key)).toEqual(['b']);
});

test('missing citations and notes retain exact displayed-source spans and line positions', async () => {
  const cell = await prepareCell('row', 'Line\nSee [@lost] and [^gone].');
  const result = computeNotebookText({cells: [cell], references: readReferences('')});
  expect(result.cells.get('row')).toMatchObject({
    source: cell.source,
    problems: [
      {code: 'missing-source', severity: 'error', from: 11, to: 15, line: 2, column: 7, isTypeError: false},
      {code: 'missing-note', severity: 'error', from: 21, to: 28, line: 2, column: 17}
    ]
  });
  expect(result.citations).toEqual([]);
  expect([...result.marks.notes]).toEqual([]);
  expect([...(result.marks.noteBacklinks ?? [])]).toEqual([]);
});

test('UTF-16 diagnostics preserve CRLF and astral characters in the displayed source', async () => {
  const cell = await prepareCell('row', '\u{10400}\r\n[@lost] [^gone]');
  const result = computeNotebookText({cells: [cell], references: readReferences('')});
  expect(result.cells.get('row')?.problems).toMatchObject([
    {code: 'missing-source', from: 6, to: 10, line: 2, column: 3},
    {code: 'missing-note', from: 12, to: 19, line: 2, column: 9}
  ]);
});

test('references keep parser error spans and unused-entry key spans in source order', async () => {
  const references = readReferences(
    '@misc{unused,title={Unused}}\n@misc{broken,year={2026}}\n@misc{used,title={Used}}'
  );
  const cell = await prepareCell('row', '[@used]');
  const result = computeNotebookText({cells: [cell], references});
  expect(result.referenceProblems).toMatchObject([
    {code: 'unused-source', severity: 'warning', from: 6, to: 12, line: 1, column: 7},
    {code: 'invalid-reference', severity: 'error', from: 35, to: 41, line: 2, column: 7}
  ]);
  expect(result.referenceProblems[1]).toMatchObject(references.parsed.problems[0] ?? {});
});

test('source lookup selects the first exact entry after bibliography moves and drops retired keys', () => {
  const wanted = '@misc{paper, title = {The {wanted} entry}, note = "Keep {quoted} content"}';
  const decoy = '@misc{other, title = {Another entry}}';
  const duplicate = '@misc{paper, title = {Not the first owner}}';
  const source = `🌍 References\r\n${decoy}\r\n${wanted}\r\n${duplicate}`;
  const original = computeNotebookText({cells: [], references: readReferences(source)});
  const entry = original.sources.get('paper');
  expect(source.slice(entry?.from, entry?.to)).toBe(wanted);

  const movedSource = `${wanted}\r\n${decoy}`;
  const moved = computeNotebookText({cells: [], references: readReferences(movedSource)});
  const movedEntry = moved.sources.get('paper');
  expect(movedSource.slice(movedEntry?.from, movedEntry?.to)).toBe(wanted);

  const retired = computeNotebookText({cells: [], references: readReferences(decoy)});
  expect(retired.sources.get('paper')).toBeUndefined();
});

test('unused notes warn at the winning definition ID, while duplicates remain errors', async () => {
  const cell = await prepareCell('row', '[^unused]: First.\n\n[^unused]: Duplicate.');
  const result = computeNotebookText({cells: [cell], references: readReferences('')});
  expect(result.cells.get('row')?.problems).toMatchObject([
    {code: 'unused-note', severity: 'warning', from: 2, to: 8},
    {code: 'duplicate-note', severity: 'error'}
  ]);
  expect([...result.marks.notes]).toEqual([]);
});

test('all cross-cell backlinks match actual anchor IDs, including flattened occurrence gaps', async () => {
  const first = await prepareCell('first', '![Chart [^n]](/chart.png)\n\nSee [^n].\n\n[^n]: Explanation.');
  const second = await prepareCell('second', '[^n] and [^n].');
  const result = computeNotebookText({
    cells: [first, second],
    references: readReferences(''),
    idPrefix: 'book'
  });
  const backlinks = result.marks.noteBacklinks?.get('n');
  const targets = [
    computeTextNoteReferenceId('first', 1, 2, 'book'),
    computeTextNoteReferenceId('second', 1, 1, 'book'),
    computeTextNoteReferenceId('second', 1, 2, 'book')
  ];
  expect(backlinks?.map(backlink => backlink.targetId)).toEqual(targets);
  const html = [first, second]
    .map(cell => fillTextTemplate(cell, undefined, result.marks, [], cell.anchorPrefix))
    .join('');
  for (const target of targets) {
    expect(html.split(`id="${target}"`)).toHaveLength(2);
  }
  expect(html).not.toContain(`href="#${targets[0]}"`);
  for (const target of targets.slice(1)) {
    expect(html).toContain(`href="#${target}"`);
  }
  expect(html.split(`id="${computeTextMarkId('note', 1, 'book')}"`)).toHaveLength(2);
  expect(html).not.toContain(`id="${computeTextNoteReferenceId('first', 1, 1, 'book')}"`);
});

test('literal code and attribute-only citations do not number sources or manufacture targets', async () => {
  const cell = await prepareCell(
    'row',
    '`[@literal] [^literal]`\n\n![[@alt] [^alt]](/plot.png)\n\nSee [@shown, p. 4].\n\n```text\n[^literal]: [@code]\n```'
  );
  const references = readReferences('@misc{shown,title={Shown}}\n@misc{alt,title={Alt}}');
  const result = computeNotebookText({cells: [cell], references});
  expect(result.citations.map(citation => citation.source.key)).toEqual(['shown']);
  expect(result.cells.get('row')?.problems).toEqual([]);
  expect([...result.marks.notes]).toEqual([]);
  const html = fillTextTemplate(cell, undefined, result.marks);
  expect(html).toContain('Source 1, p. 4');
  expect(result.referenceProblems.map(problem => problem.code)).toEqual(['unused-source']);
});

test('an unused winning definition can number a note without creating a dead backlink', () => {
  const cell = {
    id: 'row',
    anchorPrefix: 'row',
    source: '[^a]: [^b]\n\n[^b]: B.',
    expressions: [],
    html: '',
    slots: [{noteReference: 'b', occurrence: 1}],
    formulas: [],
    notes: [
      {id: 'a', html: '<p><!--typerion-slot:0--></p>\n'},
      {id: 'b', html: '<p>B.</p>\n'}
    ],
    marks: [
      {kind: 'note-definition', definitionIndex: 0, from: 0, to: 10, idFrom: 2, idTo: 3},
      {kind: 'note-reference', id: 'b', occurrence: 1, from: 6, to: 10, withinNote: 0},
      {kind: 'note-definition', definitionIndex: 1, from: 12, to: 20, idFrom: 14, idTo: 15}
    ]
  } as const;
  const result = computeNotebookText({cells: [cell], references: readReferences(''), idPrefix: 'book'});
  const html = fillTextTemplate(cell, undefined, result.marks, [], cell.anchorPrefix);
  expect([...result.marks.notes]).toEqual([['b', 1]]);
  expect(html).toContain(`id="${computeTextMarkId('note', 1, 'book')}"`);
  const absentTarget = computeTextNoteReferenceId('row', 1, 1, 'book');
  expect(html).not.toContain(`id="${absentTarget}"`);
  expect(html).not.toContain(`href="#${absentTarget}"`);
});

test('standalone CR preserves the diagnostic line and original UTF-16 span', () => {
  const cell = {
    id: 'row',
    anchorPrefix: 'row',
    source: 'x\r[^gone]',
    notes: [],
    marks: [{kind: 'note-reference', id: 'gone', occurrence: 1, from: 2, to: 9}]
  } as const satisfies NotebookTextCell;
  const result = computeNotebookText({cells: [cell], references: readReferences('')});
  expect(result.cells.get('row')?.problems).toMatchObject([
    {code: 'missing-note', from: 2, to: 9, line: 2, column: 1}
  ]);
});

/*
 * Helpers.
 */

async function prepareCell(id: string, source: string) {
  const template = await renderTextTemplate(source);
  return {...template, id, anchorPrefix: id} satisfies NotebookTextCell;
}

function readReferences(source: string) {
  return {source, parsed: parseBibtex(source)};
}
