import '#/index.css';
import {completionStatus, startCompletion} from '@codemirror/autocomplete';
import {redo, undo} from '@codemirror/commands';
import {EditorView} from '@codemirror/view';
import type {CellCompletions, CellSignatureHelp} from '@typerionlabs/compiler';
import {expect, onTestFinished, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {createCellEditorView} from '#/cellEditorView.ts';
import type {CellEditorView} from '#/cellEditorView.ts';
import {openRenameAt} from '#/symbolRename.ts';
import type {CellLanguageService} from '#/types/language.ts';

/*
 * Constants.
 */

/** A phone's screen, in CSS pixels. */
const PHONE_WIDTH = 390;

const PHONE_HEIGHT = 844;

/** Long enough for a hover's answer and CodeMirror's measure pass, past vitest's one-second default. */
const PLACEMENT_TIMEOUT_MS = 5_000;

const OPENED = 'const total = add(1, 2);';
const INSTALLED = 'const total = add(1, 2, 3);';
/** The person's own line, which the installed version kept, so their step would survive the install. */
const MINE = '// mine\n';

const HELP: CellSignatureHelp = {
  activeSignature: 0,
  signatures: [
    {
      label: 'add(...values: number[]): number',
      parameters: [{from: 4, to: 22}],
      documentation: undefined,
      activeParameter: 0
    }
  ]
};

/*
 * Tests.
 */

test('an installed source reaches the listener as typing does, and leaves undo and redo nothing to do', () => {
  const {editor, view, onSourceChange} = mount(OPENED);
  view.dispatch({changes: {from: 0, insert: MINE}, userEvent: 'input.type'});
  const installed = `${MINE}${INSTALLED}`;

  editor.replaceSource(installed);

  expect(onSourceChange).toHaveBeenLastCalledWith(installed);
  expect(undo(view)).toBe(false);
  expect(redo(view)).toBe(false);
  expect(view.state.doc.toString()).toBe(installed);
  view.dispatch({changes: {from: installed.length, insert: ' // after'}, userEvent: 'input.type'});
  expect(undo(view)).toBe(true);
  expect(view.state.doc.toString()).toBe(installed);
});

test('a caret outside the text an install changed stays where it was', () => {
  const {editor, view} = mount(OPENED);
  view.dispatch({selection: {anchor: 2, head: 5}});

  editor.replaceSource(INSTALLED);

  expect(editor.readSelection()).toEqual({from: 2, to: 5});
  expect(view.state.selection.main).toMatchObject({anchor: 2, head: 5});
});

test('an install closes an open completion list, signature help and rename field', async () => {
  const {editor, view, parent} = mount(OPENED, createService());
  view.dispatch({changes: {from: 22, insert: ','}, selection: {anchor: 23}, userEvent: 'input.type'});
  await vi.waitFor(() => expect(parent.querySelector('.cm-typerion-signature')).not.toBeNull());
  startCompletion(view);
  await expect.poll(() => completionStatus(view.state)).toBe('active');

  editor.replaceSource(INSTALLED);
  await settleEditor();

  expect(completionStatus(view.state)).toBeNull();
  expect(parent.querySelector('.cm-typerion-signature')).toBeNull();
  openRenameAt(view, 7);
  await vi.waitFor(() => expect(parent.querySelector('.cm-typerion-rename')).not.toBeNull());
  editor.replaceSource(OPENED);
  await settleEditor();
  expect(parent.querySelector('.cm-typerion-rename')).toBeNull();
});

test('a hover low on a phone screen opens inside the screen and the cell, in every engine', async () => {
  await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
  // Low enough that the hover has no room below, as for a cell near a phone's bottom edge.
  const above = document.createElement('div');
  above.style.height = `${PHONE_HEIGHT - 120}px`;
  document.body.prepend(above);
  onTestFinished(() => above.remove());
  const hover = vi.fn(async () => ({
    from: 0,
    to: 5,
    markdown: 'The total of every row the cell reads. '.repeat(8)
  }));
  const {view, parent} = mount('total + 1', {...createService(), hover});
  view.focus();
  view.dispatch({selection: {anchor: 1}});

  await showCursorHover();

  // CodeMirror mounts a tooltip off screen and places it in a later frame, so the box is read once placed.
  await vi.waitFor(
    () => {
      const box = parent.querySelector('.cm-tooltip')?.getBoundingClientRect();
      const cell = parent.getBoundingClientRect();
      expect(box?.top).toBeGreaterThanOrEqual(0);
      expect(box?.bottom).toBeLessThanOrEqual(window.innerHeight);
      expect(box?.left).toBeGreaterThanOrEqual(Math.max(0, cell.left));
      expect(box?.right).toBeLessThanOrEqual(Math.min(window.innerWidth, cell.right));
    },
    {timeout: PLACEMENT_TIMEOUT_MS}
  );
});

/*
 * Helpers.
 */

/** @sideEffect Mounts a TypeScript cell's editor, which the test removes when it ends. */
function mount(
  source: string,
  languageService?: CellLanguageService
): {
  readonly editor: CellEditorView;
  readonly view: EditorView;
  readonly parent: HTMLElement;
  readonly onSourceChange: (source: string) => void;
} {
  const parent = document.createElement('article');
  document.body.append(parent);
  const onSourceChange = vi.fn<(source: string) => void>();
  const editor = createCellEditorView({
    parent,
    source,
    label: 'Source of cell total',
    language: 'ts',
    keyBindings: [],
    onSourceChange,
    onRun: vi.fn(),
    languageService
  });
  onTestFinished(() => {
    editor.destroy();
    parent.remove();
  });
  const content = parent.querySelector<HTMLElement>('.cm-content');
  const view = content === null ? null : EditorView.findFromDOM(content);
  if (view === null) {
    throw new Error('The cell editor must mount a CodeMirror view.');
  }
  return {editor, view, parent, onSourceChange};
}

/** A language service that always has a completion and the call's signature to offer. */
function createService(): CellLanguageService {
  const complete = vi.fn(async (cellSource: string, offset: number): Promise<CellCompletions> => ({
    cellSource,
    from: offset,
    isIncomplete: false,
    items: [
      {
        label: 'total',
        labelDetail: undefined,
        source: undefined,
        kind: 6,
        detail: undefined,
        sortText: '1',
        edit: {from: offset, to: offset, insert: 'total'},
        item: {label: 'total'}
      }
    ]
  }));
  return {
    complete,
    signatureHelp: vi.fn(async () => HELP),
    hover: vi.fn(async () => undefined),
    resolve: vi.fn(async () => undefined),
    rename: vi.fn(async () => undefined),
    readImportableSpecifiers: vi.fn(() => []),
    cancel: vi.fn()
  } as unknown as CellLanguageService;
}

async function settleEditor(): Promise<void> {
  await new Promise<void>(resolve => {
    requestAnimationFrame(() => resolve());
  });
  await new Promise<void>(resolve => {
    setTimeout(resolve, 0);
  });
}

/** @sideEffect Opens the hover at the cursor, as `Mod-k Mod-i` does. */
async function showCursorHover(): Promise<void> {
  const modifier = /Mac/.test(navigator.platform) ? 'Meta' : 'Control';
  await userEvent.keyboard(`{${modifier}>}k{/${modifier}}{${modifier}>}i{/${modifier}}`);
}
