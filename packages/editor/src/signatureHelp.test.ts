import '#/index.css';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {classHighlighter} from '@lezer/highlight';
import type {CellSignatureHelp} from '@typerionlabs/compiler';
import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {editorTheme} from '#/editorTheme.ts';
import {signatureHelp} from '#/signatureHelp.ts';
import type {CellLanguageService} from '#/types/language.ts';

/*
 * Constants.
 */

const HELP: CellSignatureHelp = {
  activeSignature: 0,
  signatures: [
    {
      label: 'pow(x: number, y: number): number',
      parameters: [
        {from: 4, to: 13},
        {from: 15, to: 24}
      ],
      documentation: undefined,
      activeParameter: 1
    }
  ]
};

const DOCS_VIEWPORT = {width: 800, height: 240};
const SCROLL_PARAGRAPH_COUNT = 40;

/*
 * Tests.
 */

test('typing a comma requests help and marks and announces the active parameter', async () => {
  const ask = vi.fn().mockResolvedValue(HELP);
  const {view, parent, announce} = setUp(ask);

  typeComma(view);

  await vi.waitFor(() =>
    expect(parent.querySelector('.cm-typerion-active-parameter')?.textContent).toBe('y: number')
  );
  expect(ask).toHaveBeenCalledWith('pow(2,', 6, ',');
  expect(announce).toHaveBeenCalledExactlyOnceWith('pow(x: number, y: number): number, on y: number');
});

test('Escape while the checker works prevents dismissed help from reopening', async () => {
  const pending = createDeferred<CellSignatureHelp | undefined>();
  const ask = vi.fn().mockReturnValue(pending.promise);
  const {view, parent, announce} = setUp(ask);
  typeComma(view);
  await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
  view.focus();
  await userEvent.keyboard('{Escape}');
  view.dispatch({changes: {from: 6, insert: '3'}, selection: {anchor: 7}, userEvent: 'input.type'});

  pending.resolve(HELP);
  await pending.promise;
  await settleEditor();

  expect(parent.querySelector('.cm-typerion-signature')).toBeNull();
  expect(announce).not.toHaveBeenCalled();
  expect(ask).toHaveBeenCalledOnce();
});

test('typing an argument before initial help arrives requests and displays fresh help', async () => {
  const pending = createDeferred<CellSignatureHelp | undefined>();
  const freshHelp = {
    ...HELP,
    signatures: HELP.signatures.map(signature => ({...signature, activeParameter: 0}))
  };
  const ask = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(freshHelp);
  const {view, parent, announce} = setUp(ask);
  view.dispatch({changes: {from: 0, to: view.state.doc.length, insert: 'pow'}, selection: {anchor: 3}});
  view.dispatch({changes: {from: 3, insert: '('}, selection: {anchor: 4}, userEvent: 'input.type'});
  await vi.waitFor(() => expect(ask).toHaveBeenCalledExactlyOnceWith('pow(', 4, '('));
  view.dispatch({changes: {from: 4, insert: '2'}, selection: {anchor: 5}, userEvent: 'input.type'});

  pending.resolve(HELP);

  await vi.waitFor(() =>
    expect(parent.querySelector('.cm-typerion-active-parameter')?.textContent).toBe('x: number')
  );
  expect(ask).toHaveBeenCalledTimes(2);
  expect(ask).toHaveBeenLastCalledWith('pow(2', 5, undefined);
  expect(announce).toHaveBeenCalledExactlyOnceWith('pow(x: number, y: number): number, on x: number');
});

test('a comma typed while help shows marks no parameter until the checker answers for the next argument', async () => {
  const pending = createDeferred<CellSignatureHelp | undefined>();
  const firstHelp = {
    ...HELP,
    signatures: HELP.signatures.map(signature => ({...signature, activeParameter: 0}))
  };
  const ask = vi
    .fn()
    .mockResolvedValueOnce(firstHelp)
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue(HELP);
  const {view, parent} = setUp(ask);
  const readMarked = (): string | null | undefined =>
    parent.querySelector('.cm-typerion-active-parameter')?.textContent;
  view.dispatch({changes: {from: 0, to: view.state.doc.length, insert: 'pow'}, selection: {anchor: 3}});
  view.dispatch({changes: {from: 3, insert: '('}, selection: {anchor: 4}, userEvent: 'input.type'});
  await vi.waitFor(() => expect(readMarked()).toBe('x: number'));

  view.dispatch({changes: {from: 4, insert: '2'}, selection: {anchor: 5}, userEvent: 'input.type'});
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
  expect(readMarked()).toBe('x: number');
  typeComma(view);
  await settleEditor();

  expect(parent.querySelector('.cm-typerion-signature')?.textContent).toContain('pow(x: number, y: number)');
  expect(readMarked()).toBeUndefined();
  pending.resolve(firstHelp);
  await vi.waitFor(() => expect(readMarked()).toBe('y: number'));
  expect(ask).toHaveBeenLastCalledWith('pow(2,', 6, ',');
});

test('long documentation keeps editor focus, fits the viewport and scrolls by keyboard accessibly', async () => {
  const viewport = {width: window.innerWidth, height: window.innerHeight};
  await page.viewport(DOCS_VIEWPORT.width, DOCS_VIEWPORT.height);
  onTestFinished(() => page.viewport(viewport.width, viewport.height));
  const documentation = Array.from(
    {length: SCROLL_PARAGRAPH_COUNT},
    (_, index) => `Documentation paragraph ${index}.`
  ).join('\n\n');
  const ask = vi.fn().mockResolvedValue({
    ...HELP,
    signatures: HELP.signatures.map(signature => ({...signature, documentation}))
  });
  const {view, parent} = setUp(ask);
  parent.style.paddingBlockStart = `${DOCS_VIEWPORT.height / 2}px`;
  view.focus();
  typeComma(view);
  const docs = page.getByRole('region', {name: 'Documentation', exact: true});
  await expect.element(docs).toBeVisible();
  expect(document.activeElement).toBe(view.contentDOM);
  const element = docs.element();
  expect(element.scrollHeight).toBeGreaterThan(element.clientHeight);

  await userEvent.keyboard('{Tab}');
  await expect.element(docs).toHaveFocus();
  await userEvent.keyboard('{End}');
  await expect.poll(() => element.scrollTop).toBeGreaterThan(0);
  const box = element.getBoundingClientRect();
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
  expect((await axe.run(element)).violations).toEqual([]);
  await userEvent.keyboard('{Escape}');
  await expect.element(docs).not.toBeInTheDocument();
  expect(document.activeElement).toBe(view.contentDOM);
});

/*
 * Helpers.
 */

/** @sideEffect Waits for pending checker microtasks and the editor's next draw. */
async function settleEditor(): Promise<void> {
  await new Promise<void>(resolve => {
    requestAnimationFrame(() => resolve());
  });
}

/** @sideEffect Types a signature trigger with CodeMirror's typing annotation. */
function typeComma(view: EditorView): void {
  view.dispatch({changes: {from: 5, insert: ','}, selection: {anchor: 6}, userEvent: 'input.type'});
}

/** @sideEffect Mounts signature help over a controllable checker response. */
function setUp(ask: CellLanguageService['signatureHelp']) {
  const announce = vi.fn();
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: 'pow(2',
      selection: {anchor: 5},
      extensions: [
        editorTheme,
        signatureHelp({signatureHelp: ask} as unknown as CellLanguageService, classHighlighter, announce)
      ]
    })
  });
  onTestFinished(() => {
    view.destroy();
    parent.remove();
  });
  return {view, parent, announce};
}
