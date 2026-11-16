import '#/index.css';
import {acceptCompletion, currentCompletions, startCompletion} from '@codemirror/autocomplete';
import {EditorView} from '@codemirror/view';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import {expect, onTestFinished, test} from 'vitest';
import {userEvent} from 'vitest/browser';

import {createCellEditorView} from '#/cellEditorView.ts';
import {searchNoNodes} from '#/host.fixture.ts';
import {createNotebookLanguage} from '#/notebookLanguage.ts';

/*
 * Tests.
 */

test('the mounted R editor replaces a closed mode string, follows arguments and preserves roxygen typing', async () => {
  const source = 'typerion::table(data, select = "ma")';
  const parsed = readNotebookFile(`---\ntyperion: 1\n---\n\`\`\`r {#analysis}\n${source}\n\`\`\``);
  if (parsed.notebook === undefined) {
    throw new Error('The R authoring notebook fixture is invalid.');
  }
  const notebook = parsed.notebook;
  const checker = createNotebookChecker({resolve: () => Promise.resolve({kind: 'missing'})});
  const language = createNotebookLanguage(checker, searchNoNodes);
  language.attach({
    readNotebook: () => notebook,
    readPackageHover: () => undefined,
    openPackage: () => undefined,
    readCellName: cellId => cellId,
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
    source,
    label: 'R source',
    language: 'r',
    keyBindings: [],
    onSourceChange: () => undefined,
    onRun: () => undefined,
    languageService: language.forCell('analysis')
  });
  onTestFinished(() => {
    editor.destroy();
    checker.dispose();
    parent.remove();
  });
  const content = parent.querySelector('.cm-content');
  if (!(content instanceof HTMLElement)) {
    throw new Error('The R editor did not mount.');
  }
  const view = EditorView.findFromDOM(content);
  if (view === null) {
    throw new Error('The R editor has no CodeMirror view.');
  }
  view.focus();
  view.dispatch({selection: {anchor: source.indexOf('ma') + 2}});
  startCompletion(view);
  await expect.poll(() => currentCompletions(view.state).map(option => option.label)).toEqual(['many']);
  await expect.poll(() => acceptCompletion(view)).toBe(true);
  expect(view.state.doc.toString()).toBe('typerion::table(data, select = "many")');

  view.dispatch({
    changes: {from: 0, to: view.state.doc.length, insert: source},
    selection: {anchor: source.indexOf('"')}
  });
  startCompletion(view);
  await expect.poll(() => currentCompletions(view.state)[0]?.label).toBe('NULL');
  await expect.poll(() => acceptCompletion(view)).toBe(true);
  expect(view.state.doc.toString()).toBe('typerion::table(data, select = NULL)');

  const call = 'typerion::table(data';
  view.dispatch({
    changes: {from: 0, to: view.state.doc.length, insert: call},
    selection: {anchor: call.length}
  });
  view.dispatch({
    changes: {from: call.length, insert: ','},
    selection: {anchor: call.length + 1},
    userEvent: 'input.type'
  });
  await expect
    .poll(() => parent.querySelector('.cm-typerion-active-parameter')?.textContent)
    .toBe('select = NULL');

  view.dispatch({changes: {from: 0, to: view.state.doc.length, insert: '#'}, selection: {anchor: 1}});
  await userEvent.keyboard("'");
  expect(view.state.doc.toString()).toBe("#'");
});
