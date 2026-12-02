import {EditorView} from '@codemirror/view';
import type {CellSpan} from '@typerionlabs/compiler';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import {onTestFinished} from 'vitest';

import {createCellEditorView} from '#/cellEditorView.ts';
import {searchNoNodes} from '#/host.fixture.ts';
import {createNotebookLanguage} from '#/notebookLanguage.ts';

/** @sideEffect Mounts an R editor with the real source checker and no running R session. */
export function mountRCard(ownerLanguage: 'ts' | 'py') {
  const ownerSource =
    ownerLanguage === 'ts' ? 'export const amount = 3;' : "amount = 3\n__all__ = ['amount']";
  const source = 'cell.owner::amount';
  const notebook = readNotebookFile(
    `---\ntyperion: 1\n---\n\n\`\`\`${ownerLanguage} {#owner}\n${ownerSource}\n\`\`\`\n\n\`\`\`r {#reader}\n${source}\n\`\`\`\n`
  ).notebook;
  if (notebook === undefined) {
    throw new Error('The R card fixture must parse.');
  }
  const checker = createNotebookChecker({resolve: async () => ({kind: 'missing'})});
  const language = createNotebookLanguage(checker, searchNoNodes);
  const navigation: {target: {cell: string; span: CellSpan} | undefined} = {target: undefined};
  language.attach({
    readNotebook: () => notebook,
    readPackageHover: () => undefined,
    openPackage: () => undefined,
    editCell: () => {
      throw new Error('The R card must not edit source.');
    },
    reveal: (cell, span) => {
      navigation.target = {cell, span};
    },
    readCellName: cellId => cellId,
    readSharedNames: () => undefined,
    askR: async () => undefined,
    prepareNodeNavigation: () => ({open: () => undefined, close: () => undefined})
  });
  const parent = document.createElement('article');
  document.body.append(parent);
  const editor = createCellEditorView({
    parent,
    source,
    label: 'Source of cell reader',
    language: 'r',
    keyBindings: [],
    languageService: language.forCell('reader'),
    onSourceChange: () => undefined,
    onRun: () => undefined
  });
  const content = parent.querySelector<HTMLElement>('.cm-content');
  const view = content === null ? null : EditorView.findFromDOM(content);
  if (view === null) {
    throw new Error('The R card needs a mounted editor.');
  }
  onTestFinished(() => {
    editor.destroy();
    checker.dispose();
    parent.remove();
  });
  return {view, parent, source, ownerSource, navigation};
}
