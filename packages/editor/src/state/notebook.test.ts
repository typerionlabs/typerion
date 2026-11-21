import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Cell, Notebook} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {computeNextCellName} from '#/cellNames.ts';
import {
  cellAdded,
  cellMoved,
  cellRemoved,
  cellRenamed,
  cellShellChanged,
  dataCellChanged,
  listShapeCells,
  notebookLaidOut,
  notebookSlice,
  packageLockUpdated,
  selectExportsCellName
} from '#/state/notebook.ts';
import type {NotebookShape} from '#/state/notebook.ts';

/*
 * Constants.
 */

const NOTEBOOK: Notebook = {
  title: 'Speeds',
  summary: '',
  preview: 'b',
  frontMatter: {},
  references: '',
  lock: {packages: {}, resolved: {}, kept: {}},
  cells: [computeCell('a'), computeCell('b'), computeCell('c')]
};

const LAID_OUT = notebookSlice.reducer(
  undefined,
  notebookLaidOut({id: 'speeds', openingId: 'test-opening', notebook: NOTEBOOK})
);

/*
 * Tests.
 */

test('a new cell goes right after the row it was added below, or first, and its name is never given again', () => {
  const afterA = notebookSlice.reducer(LAID_OUT, cellAdded({afterId: 'a', cell: computeCell('cell-7')}));
  const first = notebookSlice.reducer(afterA, cellAdded({afterId: undefined, cell: computeCell('cell-8')}));

  expect(readNames(first)).toEqual(['cell-8', 'a', 'cell-7', 'b', 'c']);
});

test('a cell moves one step, and a move past either end changes nothing', () => {
  const up = notebookSlice.reducer(LAID_OUT, cellMoved({id: 'c', step: -1}));
  const pastTop = notebookSlice.reducer(LAID_OUT, cellMoved({id: 'a', step: -1}));

  expect(readNames(up)).toEqual(['a', 'c', 'b']);
  expect(readNames(pastTop)).toEqual(['a', 'b', 'c']);
});

test('the exports cell follows a move and passes over text added after it', () => {
  const moved = notebookSlice.reducer(LAID_OUT, cellMoved({id: 'c', step: -1}));
  const text = {...computeCell('outro'), language: 'md'} as const;
  const withText = notebookSlice.reducer(moved, cellAdded({afterId: 'b', cell: text}));

  expect(selectExportsCellName({notebook: LAID_OUT})).toBe('c');
  expect(selectExportsCellName({notebook: moved})).toBe('b');
  expect(selectExportsCellName({notebook: withText})).toBe('b');
});

test('the preview follows its cell through a rename, and falls back to the first figure once it is deleted', () => {
  const renamed = notebookSlice.reducer(LAID_OUT, cellRenamed({id: 'b', from: 'b', to: 'chart'}));
  const removed = notebookSlice.reducer(renamed, cellRemoved({id: 'b', name: 'chart'}));

  expect(renamed.preview).toBe('chart');
  expect(renamed.rows.ids).toEqual(['a', 'b', 'c']);
  expect(removed.preview).toBeUndefined();
  expect(readNames(removed)).toEqual(['a', 'c']);
});

test('adding beside a saved generated-looking name never replaces or drops either cell', () => {
  const opened = notebookSlice.reducer(
    undefined,
    notebookLaidOut({
      id: 'collision',
      openingId: 'test-opening',
      notebook: {...NOTEBOOK, cells: [computeCell('new-0'), computeCell('new-1')]}
    })
  );
  const added = notebookSlice.reducer(opened, cellAdded({afterId: 'new-0', cell: computeCell('added')}));
  expect(readNames(added)).toEqual(['new-0', 'added', 'new-1']);
  expect(added.rows.entities['new-0']?.cell.name).toBe('new-0');
});

test('deleting or renaming an opened default name never gives its number to another cell', () => {
  const opened = notebookSlice.reducer(
    undefined,
    notebookLaidOut({
      id: 'issued',
      openingId: 'test-opening',
      notebook: {...NOTEBOOK, cells: [computeCell('cell-1'), computeCell('cell-7')]}
    })
  );
  const renamed = notebookSlice.reducer(opened, cellRenamed({id: 'cell-7', from: 'cell-7', to: 'named'}));
  const removed = notebookSlice.reducer(renamed, cellRemoved({id: 'cell-1', name: 'cell-1'}));
  const name = computeNextCellName(readNames(removed), removed.highestIssued);
  if (name === undefined) {
    throw new Error('The next default name unexpectedly exceeded the name limit.');
  }
  const added = notebookSlice.reducer(removed, cellAdded({afterId: undefined, cell: computeCell(name)}));
  expect(name).toBe('cell-8');
  expect(readNames(added)).toEqual(['cell-8', 'named']);
});

test('a default name first issued by rename stays retired after deletion', () => {
  const renamed = notebookSlice.reducer(LAID_OUT, cellRenamed({id: 'a', from: 'a', to: 'cell-1'}));
  const removed = notebookSlice.reducer(renamed, cellRemoved({id: 'a', name: 'cell-1'}));
  expect(computeNextCellName(readNames(removed), removed.highestIssued)).toBe('cell-2');
});

test('opened and renamed large counters stay exact and serializable after their cells are removed', () => {
  const opened = notebookSlice.reducer(
    undefined,
    notebookLaidOut({
      id: 'large',
      openingId: 'test-opening',
      notebook: {...NOTEBOOK, cells: [computeCell('cell-9007199254740992')]}
    })
  );
  const renamed = notebookSlice.reducer(
    opened,
    cellRenamed({
      id: 'cell-9007199254740992',
      from: 'cell-9007199254740992',
      to: 'cell-9007199254740993'
    })
  );
  const removed = notebookSlice.reducer(
    renamed,
    cellRemoved({
      id: 'cell-9007199254740992',
      name: 'cell-9007199254740993'
    })
  );
  const restored = JSON.parse(JSON.stringify(removed)) as NotebookShape;
  expect(computeNextCellName(readNames(restored), restored.highestIssued)).toBe('cell-9007199254740994');
});

test('prototype-named cells survive opening and saving an unrelated title edit', () => {
  const original = {
    ...NOTEBOOK,
    preview: undefined,
    cells: ['before', 'constructor', 'after'].map(name => ({
      ...computeCell(name),
      language: 'md' as const,
      source: `Retain the complete ${name} cell.`
    }))
  };
  const parsed = readNotebookFile(writeNotebookFile(original));
  if (parsed.notebook === undefined) {
    throw new Error('Prototype-named cells must be admitted by the notebook format.');
  }
  const opened = notebookSlice.reducer(
    undefined,
    notebookLaidOut({id: 'prototype-names', openingId: 'test-opening', notebook: parsed.notebook})
  );
  expect(listShapeCells(opened)).toEqual(parsed.notebook.cells);
  const edited = notebookSlice.reducer(opened, notebookSlice.actions.titleChanged('Another title'));
  const saved = readNotebookFile(
    writeNotebookFile({...parsed.notebook, title: edited.title, cells: listShapeCells(edited)})
  );
  expect(saved.notebook?.cells).toEqual(parsed.notebook.cells);
});

test('a data edit changes CSV and settings atomically while retaining notebook and cell metadata', () => {
  const original = {
    ...computeCell('observations'),
    language: 'data' as const,
    source: 'name,n\nmilo,1',
    key: 'name',
    set: ['n'],
    types: [],
    read: ['output' as const],
    classes: ['wide'],
    attributes: [['custom', 'kept'] as const]
  };
  const notebook = {...NOTEBOOK, frontMatter: {custom: 'retained'}, cells: [original]};
  const opened = notebookSlice.reducer(
    undefined,
    notebookLaidOut({id: 'data', openingId: 'test-opening', notebook})
  );
  const source = 'person,n\nmilo,2';
  const settings = {key: 'person', set: [], types: [{name: 'n', type: 'number' as const}]};
  const edited = notebookSlice.reducer(opened, dataCellChanged({id: 'observations', source, settings}));
  expect(edited.rows.entities.observations?.cell).toEqual({...original, source, ...settings});
  expect(edited.rows.ids).toEqual(opened.rows.ids);
  expect(edited.title).toBe(opened.title);
  const renamed = notebookSlice.reducer(
    edited,
    cellRenamed({id: 'observations', from: 'observations', to: 'measurements'})
  );
  expect(renamed.rows.entities.observations?.cell).toEqual({
    ...original,
    source,
    ...settings,
    name: 'measurements'
  });
});

test("a view's CSS edit keeps its HTML and saves into the notebook file", () => {
  const view = {...computeCell('glow'), shell: {html: '<canvas data-view></canvas>', css: 'canvas {}'}};
  const notebook = {...NOTEBOOK, preview: undefined, cells: [view]};
  const opened = notebookSlice.reducer(
    undefined,
    notebookLaidOut({id: 'glow', openingId: 'test-opening', notebook})
  );
  const css = 'canvas { max-width: 200px; }';
  const edited = notebookSlice.reducer(opened, cellShellChanged({id: 'glow', part: 'css', text: css}));
  const saved = readNotebookFile(writeNotebookFile({...notebook, cells: listShapeCells(edited)}));

  expect(saved.notebook?.cells).toEqual([{...view, shell: {html: view.shell.html, css}}]);
});

test('a replaced Python closure removes old dependencies without changing other ecosystem pins', () => {
  const oldPin = {version: '1.0.0', sha256: 'a'.repeat(64)};
  const newPin = {version: '2.0.0', sha256: 'b'.repeat(64)};
  const original: Notebook = {
    ...NOTEBOOK,
    lock: {
      packages: {npm: {client: oldPin}, pypi: {direct: oldPin}},
      resolved: {cran: {helper: oldPin}, pypi: {direct: oldPin, obsolete: oldPin}},
      kept: {}
    }
  };
  const opened = notebookSlice.reducer(
    undefined,
    notebookLaidOut({id: 'packages', openingId: 'test-opening', notebook: original})
  );
  const updated = notebookSlice.reducer(
    opened,
    packageLockUpdated({
      packages: {pypi: {direct: newPin}},
      resolved: {pypi: {direct: newPin, replacement: newPin}}
    })
  );

  expect(updated.lock?.packages).toEqual({npm: {client: oldPin}, pypi: {direct: newPin}});
  expect(updated.lock?.resolved).toEqual({
    cran: {helper: oldPin},
    pypi: {direct: newPin, replacement: newPin}
  });
});

test('removing the final Python root keeps the notebook savable without losing other locks', () => {
  const pin = {version: '1.0.0', sha256: 'a'.repeat(64)};
  const original: Notebook = {
    ...NOTEBOOK,
    lock: {
      packages: {npm: {client: pin}},
      resolved: {cran: {helper: pin}, pypi: {removed: {...pin, isRoot: true}}},
      kept: {notes: {retained: true}}
    }
  };
  const opened = notebookSlice.reducer(
    undefined,
    notebookLaidOut({id: 'packages', openingId: 'test-opening', notebook: original})
  );
  const updated = notebookSlice.reducer(
    opened,
    packageLockUpdated({packages: {pypi: {}}, resolved: {pypi: {}}})
  );
  const saved = readNotebookFile(writeNotebookFile({...original, lock: {...original.lock, ...updated.lock}}));

  expect(saved.problems).toEqual([]);
  expect(saved.notebook?.lock).toEqual({
    packages: original.lock.packages,
    resolved: {cran: {helper: pin}},
    kept: original.lock.kept
  });
});

/*
 * Helpers.
 */

function computeCell(name: string): Cell {
  return {name, language: 'ts', source: '', read: undefined, classes: [], attributes: [], shell: undefined};
}

function readNames(state: NotebookShape): readonly string[] {
  return state.rows.ids.map(id => state.rows.entities[id]?.cell.name ?? '');
}
