import '#/index.css';
import {
  acceptCompletion,
  completionStatus,
  currentCompletions,
  startCompletion
} from '@codemirror/autocomplete';
import {EditorView} from '@codemirror/view';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import {expect, onTestFinished, test} from 'vite-plus/test';

import {createCellEditorView} from '#/cellEditorView.ts';
import {searchNoNodes} from '#/host.fixture.ts';
import {createNotebookLanguage} from '#/notebookLanguage.ts';

test('the mounted SQL editor opens, narrows and accepts static notebook completions', async () => {
  const parsed = readNotebookFile(
    [
      '---',
      'typerion: 1',
      '---',
      '```csv {#sales}',
      'amount,region,"quote""column"',
      '12,west,example',
      '```',
      '```r {#analysis}',
      "#' @export",
      'mystery <- arbitrary()',
      '```',
      '```sql {#query}',
      'select * from cell.',
      '```'
    ].join('\n')
  );
  if (parsed.notebook === undefined) {
    throw new Error(`Invalid SQL completion notebook fixture: ${JSON.stringify(parsed)}`);
  }
  const notebook = parsed.notebook;
  const current = {notebook};
  const checker = createNotebookChecker({resolve: () => Promise.resolve({kind: 'missing'})});
  const language = createNotebookLanguage(checker, searchNoNodes);
  const service = language.forCell('query');
  language.attach({
    readNotebook: () => current.notebook,
    readPackageHover: () => undefined,
    openPackage: () => undefined,
    readCellName: id => id,
    editCell: () => undefined,
    reveal: () => undefined,
    readSharedNames: () => undefined,
    askR: () => Promise.resolve(undefined),
    prepareNodeNavigation: () => ({open: () => undefined, close: () => undefined})
  });
  const parent = document.createElement('div');
  document.body.append(parent);
  const editor = createCellEditorView({
    parent,
    source: 'select * from cell.',
    label: 'SQL source',
    language: 'sql',
    keyBindings: [],
    onSourceChange: () => undefined,
    onRun: () => undefined,
    languageService: service
  });
  const content = parent.querySelector('.cm-content');
  if (!(content instanceof HTMLElement)) {
    throw new Error('The SQL editor did not mount.');
  }
  const view = EditorView.findFromDOM(content);
  if (view === null) {
    throw new Error('The SQL editor has no CodeMirror view.');
  }
  onTestFinished(() => {
    editor.destroy();
    checker.dispose();
    parent.remove();
  });
  view.focus();
  view.dispatch({selection: {anchor: view.state.doc.length}});
  expect(startCompletion(view)).toBe(true);
  await expect.poll(() => completionStatus(view.state), {timeout: 60_000}).toBe('active');
  expect(currentCompletions(view.state).find(option => option.label === 'cell.sales')?.type).toBe('class');
  expect(currentCompletions(view.state).find(option => option.label === 'cell.analysis.mystery')?.type).toBe(
    'text'
  );
  view.dispatch({
    changes: {from: view.state.doc.length, insert: 'sa'},
    selection: {anchor: view.state.doc.length + 2},
    userEvent: 'input.type'
  });
  await expect
    .poll(() => currentCompletions(view.state).map(option => option.label), {timeout: 60_000})
    .toEqual(['cell.sales']);
  await expect.poll(() => acceptCompletion(view), {timeout: 60_000}).toBe(true);
  expect(view.state.doc.toString()).toBe('select * from cell.sales');

  const source = 'select s.am from cell.sales s';
  const offset = source.indexOf('am') + 2;
  view.dispatch({changes: {from: 0, to: view.state.doc.length, insert: source}, selection: {anchor: offset}});
  expect(startCompletion(view)).toBe(true);
  await expect
    .poll(() => currentCompletions(view.state).map(option => option.label), {timeout: 60_000})
    .toContain('amount');
  await expect.poll(() => acceptCompletion(view), {timeout: 60_000}).toBe(true);
  expect(view.state.doc.toString()).toBe('select s."amount" from cell.sales s');

  const quoted = 'select s."quote" from cell.sales s';
  const quotedOffset = quoted.indexOf('quote') + 'quote'.length;
  view.dispatch({
    changes: {from: 0, to: view.state.doc.length, insert: quoted},
    selection: {anchor: quotedOffset}
  });
  expect(startCompletion(view)).toBe(true);
  await expect
    .poll(() => currentCompletions(view.state).map(option => option.label), {timeout: 60_000})
    .toContain('quote"column');
  await expect.poll(() => acceptCompletion(view), {timeout: 60_000}).toBe(true);
  expect(view.state.doc.toString()).toBe('select s."quote""column" from cell.sales s');

  current.notebook = {
    ...notebook,
    cells: notebook.cells.map(cell =>
      cell.name === 'sales' && cell.language === 'data'
        ? {...cell, name: 'renamed', source: 'total\n20'}
        : cell
    )
  };
  const changed = await service.readSqlCompletionCatalog?.();
  expect(
    changed?.tables.find(table => table.name === 'cell.renamed')?.columns.map(column => column.name)
  ).toEqual(['total']);
  current.notebook = {...current.notebook, cells: current.notebook.cells.toReversed()};
  expect((await service.readSqlCompletionCatalog?.())?.tables).toEqual([]);
});
