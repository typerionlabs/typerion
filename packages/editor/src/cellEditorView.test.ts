import '#/index.css';
import {completionStatus, startCompletion} from '@codemirror/autocomplete';
import {redo, undo} from '@codemirror/commands';
import {diagnosticCount, forEachDiagnostic} from '@codemirror/lint';
import {EditorView} from '@codemirror/view';
import type {CellCompletions, CellSignatureHelp} from '@typerionlabs/compiler';
import {expect, onTestFinished, test, vi} from 'vitest';
import type {Mock} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {createCellEditorView} from '#/cellEditorView.ts';
import type {CellEditorLanguage, CellEditorView} from '#/cellEditorView.ts';
import {createEditHistoryGroup} from '#/editHistory.ts';
import {EDITOR_KEYBOARD_HINT_ID} from '#/EditorKeyboardHint.tsx';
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

test.each(['ts', 'py', 'r', 'sql'] as const)(
  'Shift+Enter runs and advances from %s without changing the source',
  async language => {
    const {view, onRunAndAdvance, onSourceChange} = mount(OPENED, undefined, language);
    view.focus();
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    expect(onRunAndAdvance).toHaveBeenCalledOnce();
    expect(view.state.doc.toString()).toBe(OPENED);
    expect(onSourceChange).not.toHaveBeenCalled();
  }
);

test('Shift+Enter runs while a completion request is pending but no list is open', async () => {
  const pending = createDeferred<CellCompletions>();
  const service = {...createService(), complete: () => pending.promise};
  const {view, onRunAndAdvance, onSourceChange} = mount(OPENED, service);
  onTestFinished(() => pending.resolve({cellSource: OPENED, from: 0, isIncomplete: false, items: []}));
  view.focus();
  startCompletion(view);
  await expect.poll(() => completionStatus(view.state)).toBe('pending');
  await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
  expect(onRunAndAdvance).toHaveBeenCalledOnce();
  expect(view.state.doc.toString()).toBe(OPENED);
  expect(onSourceChange).not.toHaveBeenCalled();
});

test('Shift+Enter leaves text editing and completion lists alone', async () => {
  const text = mount('A paragraph', undefined, 'md');
  text.view.focus();
  text.view.dispatch({selection: {anchor: text.view.state.doc.length}});
  await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
  expect(text.view.state.doc.toString()).toBe('A paragraph\n');
  expect(text.onRunAndAdvance).not.toHaveBeenCalled();

  const code = mount(OPENED, createService());
  code.view.focus();
  startCompletion(code.view);
  await expect.poll(() => completionStatus(code.view.state)).toBe('active');
  await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
  expect(code.onRunAndAdvance).not.toHaveBeenCalled();
});

test('Shift+Enter cannot run behind a dialog or from a composing key', async () => {
  const {view, parent, onRunAndAdvance} = mount(OPENED);
  const main = document.createElement('main');
  parent.replaceWith(main);
  main.append(parent);
  onTestFinished(() => main.remove());
  view.focus();
  main.setAttribute('aria-hidden', 'true');
  await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
  expect(onRunAndAdvance).not.toHaveBeenCalled();
  main.removeAttribute('aria-hidden');
  view.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', {key: 'Enter', shiftKey: true, isComposing: true, bubbles: true})
  );
  expect(onRunAndAdvance).not.toHaveBeenCalled();
});

test.each(['ts', 'py', 'r', 'sql'] as const)(
  '%s starts with a prompt that typing removes without adding it to source or undo',
  async language => {
    await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
    const {view, parent, onSourceChange} = mount('', undefined, language);
    const prompt = parent.querySelector('.cm-placeholder')!;
    const box = prompt.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(PHONE_WIDTH);
    expect(view.state.doc.toString()).toBe('');
    view.focus();

    await userEvent.keyboard('42');

    expect(parent.querySelector('.cm-placeholder')).toBeNull();
    expect(onSourceChange).toHaveBeenLastCalledWith('42');
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('');
    expect(parent.querySelector('.cm-placeholder')?.checkVisibility()).toBe(true);
  }
);

test.each(['ts', 'py'] as const)(
  '%s edits retire tooltip fixes while preserving mapped diagnostics until a fresh check',
  async language => {
    const {editor, view} = mount('name()', undefined, language);
    const problems = [
      {
        from: 0,
        to: 4,
        line: 1,
        column: 1,
        severity: 'error',
        message: 'Import this name.',
        code: undefined,
        isTypeError: true,
        fixes: [{kind: 'edit', title: 'Import name', edits: [{from: 0, to: 0, insert: 'import name\n'}]}]
      }
    ] as const;
    editor.showProblems(problems, vi.fn());
    await vi.waitFor(() => expect(diagnosticCount(view.state)).toBe(1));
    view.dispatch({changes: {from: 0, insert: '\n'}});

    await vi.waitFor(() => {
      expect(diagnosticCount(view.state)).toBe(1);
      forEachDiagnostic(view.state, (diagnostic, from, to) => {
        expect(diagnostic.actions).toEqual([]);
        expect({from, to}).toEqual({from: 1, to: 5});
        expect(diagnostic.message).toBe(problems[0].message);
      });
    });
    editor.showProblems([{...problems[0], from: 1, to: 5, line: 2}], vi.fn());
    await vi.waitFor(() => {
      expect(diagnosticCount(view.state)).toBe(1);
      forEachDiagnostic(view.state, diagnostic => {
        expect(diagnostic.actions?.map(action => action.name)).toEqual(['Import name']);
      });
    });
  }
);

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
  await expect.poll(() => completionStatus(view.state)).toBeNull();
  await expect.poll(() => parent.querySelector('.cm-typerion-signature')).toBeNull();
  openRenameAt(view, 7);
  await vi.waitFor(() => expect(parent.querySelector('.cm-typerion-rename')).not.toBeNull());
  editor.replaceSource(OPENED);
  await expect.poll(() => parent.querySelector('.cm-typerion-rename')).toBeNull();
});

test('F2 in an R cell opens the rename field, which says why its names stay as they are', async () => {
  const refusal = 'R names can’t be renamed.';
  const rename = vi.fn(async () => refusal);
  const {view, parent} = mount('speed <- 3', {...createService(), rename}, 'r');
  view.focus();
  view.dispatch({selection: {anchor: 1}});

  await userEvent.keyboard('{F2}');
  await vi.waitFor(() =>
    expect(parent.querySelector('.cm-typerion-rename input')).toBe(document.activeElement)
  );
  await userEvent.keyboard('{Enter}');

  await vi.waitFor(() => expect(parent.querySelector('.cm-typerion-rename p')?.textContent).toBe(refusal));
});

test.each(['ts', 'md'] as const)(
  '%s editors leave on the first Escape then Tab, including when completion consumes Escape',
  async language => {
    const {view, parent} = mount(OPENED, createService(), language);
    const next = document.createElement('input');
    next.setAttribute('aria-label', 'Next');
    parent.after(next);
    onTestFinished(() => next.remove());
    view.focus();
    startCompletion(view);
    await expect.poll(() => completionStatus(view.state)).toBe('active');

    expect(view.contentDOM.getAttribute('aria-describedby')).toBe(EDITOR_KEYBOARD_HINT_ID);
    await userEvent.keyboard('{Escape}{Tab}');

    expect(document.activeElement).toBe(next);
    expect(view.state.doc.toString()).toBe(OPENED);
    view.focus();
    await userEvent.keyboard('{Tab}');
    expect(view.hasFocus).toBe(true);
    expect(view.state.doc.toString()).not.toBe(OPENED);
    await userEvent.keyboard('{Escape}{Tab}');
    expect(document.activeElement).toBe(next);
  }
);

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

test('a text cell loads no diagram grammar until a fence names one, then colors that diagram', async () => {
  // The page's buffer of fetches is full by now, and a grammar fetched from here on must be seen.
  performance.clearResourceTimings();
  const {view, parent} = mount('## Moons\n\nPlain prose with `code`.\n', undefined, 'md');
  await new Promise(resolve => requestAnimationFrame(resolve));
  expect(listLoadedGrammars()).toEqual([]);

  view.dispatch({
    changes: {from: view.state.doc.length, insert: '\n```mermaid\nflowchart LR\n  A --> B\n```\n'},
    userEvent: 'input.type'
  });

  const kind = () =>
    [...parent.querySelectorAll('.cm-line span')].find(span => span.textContent === 'flowchart');
  await expect.poll(() => kind()?.className ?? '', {timeout: PLACEMENT_TIMEOUT_MS}).not.toBe('');
  const line = kind()?.closest('.cm-line');
  expect(line === null || line === undefined ? '' : getComputedStyle(line).color).not.toBe(
    getComputedStyle(kind() ?? parent).color
  );
  expect(listLoadedGrammars()).toEqual(['mermaidLanguage']);
});

test.each(['owner', 'reader'] as const)('a rename undoes and redoes every cell from its %s', async origin => {
  const owner = mount('export const rate = 3;');
  const reader = mount('from cell.owner import rate\nprint(rate)', undefined, 'py');
  const group = createEditHistoryGroup();
  owner.editor.applyEdits([{from: 13, to: 17, insert: 'speed'}], group);
  reader.editor.applyEdits(
    [
      {from: 23, to: 27, insert: 'speed'},
      {from: 34, to: 38, insert: 'speed'}
    ],
    group
  );
  const view = origin === 'owner' ? owner.view : reader.view;
  expect(undo(view)).toBe(true);
  await expect
    .poll(() => [owner.view.state.doc.toString(), reader.view.state.doc.toString()])
    .toEqual(['export const rate = 3;', 'from cell.owner import rate\nprint(rate)']);
  expect(redo(view)).toBe(true);
  await expect
    .poll(() => [owner.view.state.doc.toString(), reader.view.state.doc.toString()])
    .toEqual(['export const speed = 3;', 'from cell.owner import speed\nprint(speed)']);
});

test('a linked rename leaves later typing alone and refuses a partial undo until it is undone', async () => {
  const owner = mount('rate');
  const reader = mount('rate');
  const group = createEditHistoryGroup();
  for (const current of [owner, reader]) {
    current.editor.applyEdits([{from: 0, to: 4, insert: 'speed'}], group);
  }
  reader.view.dispatch({changes: {from: 5, insert: ' + 1'}, userEvent: 'input.type'});
  undo(owner.view);
  await Promise.resolve();
  expect(owner.view.state.doc.toString()).toBe('speed');
  expect(reader.view.state.doc.toString()).toBe('speed + 1');
  undo(reader.view);
  expect(reader.view.state.doc.toString()).toBe('speed');
  undo(owner.view);
  await expect
    .poll(() => [owner.view.state.doc.toString(), reader.view.state.doc.toString()])
    .toEqual(['rate', 'rate']);
});

/*
 * Helpers.
 */

/** The diagram grammars this page has fetched, by module name. */
function listLoadedGrammars(): readonly string[] {
  return performance
    .getEntriesByType('resource')
    .flatMap(entry => /\/(mermaidLanguage|dotLanguage)\.ts/.exec(entry.name)?.[1] ?? []);
}

/** @sideEffect Mounts a cell's editor, TypeScript unless said, which the test removes when it ends. */
function mount(
  source: string,
  languageService?: CellLanguageService,
  language: CellEditorLanguage = 'ts'
): {
  readonly editor: CellEditorView;
  readonly view: EditorView;
  readonly parent: HTMLElement;
  readonly onSourceChange: (source: string) => void;
  readonly onRunAndAdvance: Mock<() => void>;
} {
  const parent = document.createElement('article');
  document.body.append(parent);
  const onSourceChange = vi.fn<(source: string) => void>();
  const onRunAndAdvance = vi.fn();
  const editor = createCellEditorView({
    parent,
    source,
    label: 'Source of cell total',
    language,
    keyBindings: [],
    onSourceChange,
    onRun: vi.fn(),
    onRunAndAdvance,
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
  return {editor, view, parent, onSourceChange, onRunAndAdvance};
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

/** @sideEffect Opens the hover at the cursor, as `Mod-k Mod-i` does. */
async function showCursorHover(): Promise<void> {
  const modifier = /Mac/.test(navigator.platform) ? 'Meta' : 'Control';
  await userEvent.keyboard(`{${modifier}>}k{/${modifier}}{${modifier}>}i{/${modifier}}`);
}
