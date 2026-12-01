import {combineSlices, configureStore} from '@reduxjs/toolkit';
import type {Cell, Notebook} from '@typerionlabs/format';
import {computeTextNoteReferenceId} from '@typerionlabs/format/text-targets';
import {expect, test} from 'vitest';

import {cellEdited, cellsSlice, notebookClosed} from '#/state/cells.ts';
import {
  cellAdded,
  cellMoved,
  cellRemoved,
  cellRenamed,
  cellSourceSet,
  notebookLaidOut,
  notebookSlice,
  referencesChanged
} from '#/state/notebook.ts';
import {createSelectNotebookText, selectPreparedTextCell, textPrepared, textSlice} from '#/state/text.ts';
import type {TextPrepared, TextState} from '#/state/text.ts';
import {renderTextTemplate} from '#/textRendering.ts';

/*
 * Store.
 */

function createStore() {
  return configureStore({reducer: combineSlices(notebookSlice, textSlice, cellsSlice)});
}

/*
 * Tests.
 */

test('heading ids follow row order, not cell names, and survive serialized metadata', async () => {
  const store = createStore();
  const source = '## Results';
  store.dispatch(
    notebookLaidOut({
      id: 'book',
      openingId: 'test-opening',
      notebook: makeNotebook([makeCell('a', source), makeCell('b', source)])
    })
  );
  for (const cellId of ['a', 'b']) {
    store.dispatch(textPrepared(await prepare('book', cellId, source)));
  }
  const select = createSelectNotebookText();
  const before = select(store.getState(), 'book');
  expect(before?.marks.headingIds?.get('a')).toEqual(['results']);
  expect(before?.marks.headingIds?.get('b')).toEqual(['results-1']);
  store.dispatch(cellMoved({id: 'b', step: -1}));
  store.dispatch(cellRenamed({id: 'a', from: 'a', to: 'renamed'}));
  const text = JSON.parse(JSON.stringify(store.getState().text)) as TextState;
  const moved = select({...store.getState(), text}, 'book');
  expect(moved?.marks.headingIds?.get('a')).toEqual(['results-1']);
  expect(moved?.marks.headingIds?.get('b')).toEqual(['results']);
});

test('the normalized cache stores trusted source metadata without prepared HTML or runtime values', async () => {
  const store = createStore();
  store.dispatch(
    notebookLaidOut({
      id: 'book',
      openingId: 'test-opening',
      notebook: makeNotebook([makeCell('row', '[^n]\n\n[^n]: Body.')])
    })
  );
  const template = await renderTextTemplate('[^n]\n\n[^n]: Body.');
  store.dispatch(textPrepared({...template, notebookId: 'book', cellId: 'row'}));
  const entry = selectPreparedTextCell(store.getState(), 'book', 'row');
  expect(Object.keys(store.getState().text.cells.entities)).toEqual(['row']);
  expect(JSON.parse(JSON.stringify(store.getState().text))).toEqual(store.getState().text);
  expect(entry).not.toHaveProperty('html');
  expect(entry).not.toHaveProperty('values');
  expect(entry?.notes[0]).not.toHaveProperty('html');
});

test('late results from another notebook or a closed notebook do not revive metadata', async () => {
  const store = createStore();
  const old = await prepare('old', 'row', '[@old]');
  store.dispatch(
    notebookLaidOut({
      id: 'old',
      openingId: 'test-opening',
      notebook: makeNotebook([makeCell('row', old.source)])
    })
  );
  store.dispatch(textPrepared(old));
  store.dispatch(
    notebookLaidOut({id: 'new', openingId: 'test-opening', notebook: makeNotebook([makeCell('row', 'New')])})
  );
  const fresh = store.getState().text;
  store.dispatch(textPrepared(old));
  expect(store.getState().text).toBe(fresh);
  expect(selectPreparedTextCell(store.getState(), 'old', 'row')).toBeUndefined();
  store.dispatch(notebookClosed());
  store.dispatch(textPrepared(await prepare('new', 'row', 'New')));
  expect(store.getState().text.notebookId).toBeUndefined();
  expect(store.getState().text.cells.ids).toEqual([]);
});

test('removal retires stable IDs even before their first preparation and name reuse gets a different entry', async () => {
  const store = createStore();
  const old = await prepare('book', 'row', 'Old');
  store.dispatch(
    notebookLaidOut({
      id: 'book',
      openingId: 'test-opening',
      notebook: makeNotebook([makeCell('row', old.source)])
    })
  );
  store.dispatch(cellRemoved({id: 'row', name: 'row'}));
  store.dispatch(cellAdded({afterId: undefined, cell: makeCell('row', 'New')}));
  store.dispatch(textPrepared(old));
  const replacementId = store.getState().notebook.rows.ids[0];
  if (replacementId === undefined) {
    throw new Error('The replacement cell has no row.');
  }
  expect(replacementId).not.toBe('row');
  store.dispatch(textPrepared(await prepare('book', replacementId, 'New')));
  expect(store.getState().text.cells.ids).toEqual([replacementId]);
  expect(selectPreparedTextCell(store.getState(), 'book', 'row')).toBeUndefined();
  expect(selectPreparedTextCell(store.getState(), 'book', replacementId)?.source).toBe('New');
  store.dispatch(cellRemoved({id: replacementId, name: 'row'}));
  store.dispatch(textPrepared(await prepare('book', replacementId, 'New')));
  expect(store.getState().text.cells.ids).toEqual([]);
});

test('deleted opening row IDs stay retired when later Markdown cells acquire references and notes', async () => {
  const store = createStore();
  const firstRetiredId = 'new-0';
  const retiredIds = [firstRetiredId, 'new-2'];
  const old = await prepare('book', firstRetiredId, '[@retired]');
  store.dispatch(
    notebookLaidOut({
      id: 'book',
      openingId: 'test-opening',
      notebook: makeNotebook(
        retiredIds.map(cellId => makeCell(cellId, old.source)),
        '@misc{fresh,title={Fresh}}'
      )
    })
  );
  for (const cellId of retiredIds) {
    store.dispatch(cellRemoved({id: cellId, name: cellId}));
  }
  store.dispatch(textPrepared(old));
  const source = '[@fresh] [@missing] [^n]\n\n[^n]: Current note.';
  const replacementIds: string[] = [];
  for (const name of ['first', 'second', 'third']) {
    store.dispatch(cellAdded({afterId: replacementIds.at(-1), cell: makeCell(name, source)}));
    const cellId = store.getState().notebook.rows.ids.at(-1);
    if (cellId === undefined) {
      throw new Error('The added cell has no row.');
    }
    replacementIds.push(cellId);
    store.dispatch(textPrepared(await prepare('book', cellId, source)));
  }
  const result = createSelectNotebookText()(store.getState(), 'book', 'article');
  expect(result?.citations.map(citation => citation.source.key)).toEqual(['fresh']);
  expect(result?.marks.noteOwners?.get('n')).toEqual({
    anchorPrefix: replacementIds[0],
    definitionIndex: 0
  });
  expect(result?.marks.noteBacklinks?.get('n')?.map(backlink => backlink.targetId)).toEqual(
    replacementIds.map(cellId => computeTextNoteReferenceId(cellId, 1, 1, 'article'))
  );
  for (const cellId of replacementIds) {
    expect(retiredIds).not.toContain(cellId);
    expect(result?.cells.get(cellId)?.source).toBe(source);
    expect(result?.cells.get(cellId)?.problems.some(problem => problem.code === 'missing-source')).toBe(true);
  }
  for (const cellId of retiredIds) {
    expect(selectPreparedTextCell(store.getState(), 'book', cellId)).toBeUndefined();
  }
});

test('a new layout clears previous metadata and row retirement', async () => {
  const store = createStore();
  const notebook = makeNotebook([makeCell('row', 'Text')]);
  store.dispatch(notebookLaidOut({id: 'first', openingId: 'test-opening', notebook}));
  store.dispatch(cellRemoved({id: 'row', name: 'row'}));
  store.dispatch(notebookLaidOut({id: 'second', openingId: 'test-opening', notebook}));
  store.dispatch(textPrepared(await prepare('second', 'row', 'Text')));
  expect(store.getState().text.removedCellIds).toEqual({});
  expect(store.getState().text.cells.ids).toEqual(['row']);
});

test('diagnostics stay paired to displayed source through typing, renames and unrelated runtime actions', async () => {
  const store = createStore();
  const displayed = 'See [@missing] [^gone].';
  store.dispatch(
    notebookLaidOut({
      id: 'book',
      openingId: 'test-opening',
      notebook: makeNotebook([makeCell('row', displayed)])
    })
  );
  store.dispatch(textPrepared(await prepare('book', 'row', displayed)));
  const select = createSelectNotebookText();
  const before = select(store.getState(), 'book', 'article');
  const entry = selectPreparedTextCell(store.getState(), 'book', 'row');
  store.dispatch(cellSourceSet({id: 'row', source: 'Short'}));
  store.dispatch(cellRenamed({id: 'row', from: 'row', to: 'renamed'}));
  store.dispatch(cellEdited('renamed'));
  expect(select(store.getState(), 'book', 'article')).toBe(before);
  expect(selectPreparedTextCell(store.getState(), 'book', 'row')).toBe(entry);
  expect(before?.cells.get('row')).toMatchObject({
    source: displayed,
    problems: [
      {from: 6, to: 13},
      {from: 15, to: 22}
    ]
  });
  store.dispatch(textPrepared(await prepare('book', 'row', 'Short')));
  const after = select(store.getState(), 'book', 'article');
  expect(after).not.toBe(before);
  expect(after?.cells.get('row')).toEqual({source: 'Short', problems: []});
});

test('selectors use current row order and references while anchors keep stable row identities', async () => {
  const store = createStore();
  const first = '[@a] [^n]\n\n[^n]: Note.';
  const second = '[@b] [^n]';
  store.dispatch(
    notebookLaidOut({
      id: 'book',
      openingId: 'test-opening',
      notebook: makeNotebook(
        [makeCell('a', first), makeCell('b', second)],
        '@misc{a,title={A}}\n@misc{b,title={B}}'
      )
    })
  );
  store.dispatch(textPrepared(await prepare('book', 'a', first)));
  store.dispatch(textPrepared(await prepare('book', 'b', second)));
  const select = createSelectNotebookText();
  const before = select(store.getState(), 'book', 'article');
  expect(before?.citations.map(citation => citation.source.key)).toEqual(['a', 'b']);
  store.dispatch(cellMoved({id: 'b', step: -1}));
  store.dispatch(cellRenamed({id: 'a', from: 'a', to: 'renamed'}));
  const moved = select(store.getState(), 'book', 'article');
  expect(moved?.citations.map(citation => citation.source.key)).toEqual(['b', 'a']);
  expect(moved?.marks.noteOwners?.get('n')).toEqual({anchorPrefix: 'a', definitionIndex: 0});
  expect(moved?.marks.noteBacklinks?.get('n')?.map(backlink => backlink.targetId)).toEqual([
    computeTextNoteReferenceId('b', 1, 1, 'article'),
    computeTextNoteReferenceId('a', 1, 1, 'article')
  ]);
  store.dispatch(referencesChanged('@misc{a,title={Changed}}'));
  const changed = select(store.getState(), 'book', 'article');
  expect(changed?.citations.map(citation => citation.source.title)).toEqual(['Changed']);
  expect(changed?.cells.get('b')?.problems[0]?.code).toBe('missing-source');
  expect(select(store.getState(), 'other', 'article')).toBeUndefined();
  const scoped = select(store.getState(), 'book', 'other-prefix');
  expect(scoped?.marks.noteBacklinks?.get('n')?.[0]?.targetId).toBe(
    computeTextNoteReferenceId('b', 1, 1, 'other-prefix')
  );
});

test('serialized metadata retains enough information to derive numbers and backlinks without rendering again', async () => {
  const store = createStore();
  store.dispatch(
    notebookLaidOut({
      id: 'book',
      openingId: 'test-opening',
      notebook: makeNotebook([makeCell('row', '[^n]\n\n[^n]: Note.')])
    })
  );
  store.dispatch(textPrepared(await prepare('book', 'row', '[^n]\n\n[^n]: Note.')));
  const restored = JSON.parse(JSON.stringify(store.getState().text)) as TextState;
  const select = createSelectNotebookText();
  const result = select({...store.getState(), text: restored}, 'book', 'book');
  expect([...(result?.marks.notes ?? [])]).toEqual([['n', 1]]);
  expect(result?.marks.noteBacklinks?.get('n')?.[0]?.targetId).toBe(
    computeTextNoteReferenceId('row', 1, 1, 'book')
  );
});

test('prototype-named text metadata has no inherited entry and derives real note ownership', async () => {
  const store = createStore();
  const source = '[@paper] [^n]\n\n[^n]: Current definition.';
  const notebook = makeNotebook([makeCell('constructor', source)], '@misc{paper,title={Kept}}');
  store.dispatch(notebookLaidOut({id: 'book', openingId: 'test-opening', notebook}));
  expect(selectPreparedTextCell(store.getState(), 'book', 'constructor')).toBeUndefined();
  store.dispatch(textPrepared(await prepare('book', 'constructor', source)));
  const result = createSelectNotebookText()(store.getState(), 'book', 'article');
  expect(result?.citations.map(citation => citation.source.key)).toEqual(['paper']);
  expect(result?.marks.noteOwners?.get('n')).toEqual({
    anchorPrefix: 'constructor',
    definitionIndex: 0
  });
  store.dispatch(notebookClosed());
  store.dispatch(notebookLaidOut({id: 'book', openingId: 'test-opening', notebook}));
  expect(selectPreparedTextCell(store.getState(), 'book', 'constructor')).toBeUndefined();
  store.dispatch(textPrepared(await prepare('book', 'constructor', source)));
  expect(
    createSelectNotebookText()(store.getState(), 'book', 'article')?.cells.get('constructor')?.source
  ).toBe(source);
});

/*
 * Helpers.
 */

function makeNotebook(cells: readonly Cell[], references = ''): Notebook {
  return {
    title: '',
    summary: '',
    preview: undefined,
    frontMatter: {},
    cells,
    references,
    lock: {packages: {}, resolved: {}, kept: {}}
  };
}

function makeCell(name: string, source: string): Cell {
  return {name, language: 'md', source, read: undefined, classes: [], attributes: [], shell: undefined};
}

async function prepare(notebookId: string, cellId: string, source: string): Promise<TextPrepared> {
  const template = await renderTextTemplate(source);
  return {
    notebookId,
    cellId,
    source,
    marks: template.marks,
    notes: template.notes.map(note => ({id: note.id})),
    headings: template.headings
  };
}
