import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {expect, onTestFinished, test, vi} from 'vitest';
import {userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {symbolReferences} from '#/symbolReferences.ts';
import type {CellLanguageService, SymbolReferences} from '#/types/language.ts';

/*
 * Constants.
 */

const FOUND: SymbolReferences = {
  name: 'speed',
  references: [
    {cellName: 'config', span: {from: 0, to: 5}, line: 1, text: 'speed', match: {from: 0, to: 5}},
    {cellName: 'use', span: {from: 8, to: 13}, line: 2, text: 'speed * 2', match: {from: 0, to: 5}}
  ]
};

/*
 * Tests.
 */

test('Shift-F12 names the loading dialog and focuses results for keyboard navigation', async () => {
  const pending = createDeferred<SymbolReferences | string>();
  const {view, revealReference, parent} = setUp(vi.fn().mockReturnValue(pending.promise));
  view.focus();
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  await vi.waitFor(() =>
    expect(parent.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Finding references…')
  );

  pending.resolve(FOUND);

  const buttons = await vi.waitFor(() => {
    const found = [...parent.querySelectorAll('button')];
    expect(found).toHaveLength(2);
    expect(document.activeElement).toBe(found[0]);
    return found;
  });
  expect(parent.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('2 references to speed');
  await userEvent.keyboard('{ArrowUp}');
  expect(document.activeElement).toBe(buttons[1]);
  await userEvent.keyboard('{Enter}');
  expect(revealReference).toHaveBeenCalledWith(FOUND.references[1]);
  expect(parent.querySelector('[role="dialog"]')).toBeNull();
});

test('a superseded request at the same offset cannot replace the newer results', async () => {
  const first = createDeferred<SymbolReferences | string>();
  const second = createDeferred<SymbolReferences | string>();
  const announce = vi.fn();
  const {view, parent} = setUp(
    vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
    announce
  );
  view.focus();
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  second.resolve(FOUND);
  await vi.waitFor(() => expect(parent.querySelector('button')).toBe(document.activeElement));

  first.resolve('The notebook changed while finding references. Find them again.');
  await first.promise;
  await Promise.resolve();

  expect(announce.mock.calls).toEqual([['2 references to speed']]);
  expect(parent.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('2 references to speed');
  await userEvent.keyboard('{Escape}');
  expect(parent.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(view.contentDOM);
});

test('Escape in the editor dismisses loading references and their late answer cannot steal focus', async () => {
  const pending = createDeferred<SymbolReferences | string>();
  const announce = vi.fn();
  const {view, parent} = setUp(vi.fn().mockReturnValue(pending.promise), announce);
  view.focus();
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  await vi.waitFor(() =>
    expect(parent.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Finding references…')
  );
  expect(document.activeElement).toBe(view.contentDOM);

  await userEvent.keyboard('{Escape}');
  await vi.waitFor(() => expect(parent.querySelector('[role="dialog"]')).toBeNull());
  pending.resolve(FOUND);
  await pending.promise;
  await settleEditor();

  expect(parent.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(view.contentDOM);
  expect(announce).not.toHaveBeenCalled();
});

test('Escape in the editor dismisses a refused references dialog', async () => {
  const {view, parent} = setUp(vi.fn().mockResolvedValue('There’s no name here to find references to.'));
  view.focus();
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  await vi.waitFor(() =>
    expect(parent.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      'There’s no name here to find references to.'
    )
  );
  expect(document.activeElement).toBe(view.contentDOM);

  await userEvent.keyboard('{Escape}');

  await vi.waitFor(() => expect(parent.querySelector('[role="dialog"]')).toBeNull());
  expect(document.activeElement).toBe(view.contentDOM);
});

test('destroying the editor releases a pending references response without announcing it', async () => {
  const pending = createDeferred<SymbolReferences | string>();
  const announce = vi.fn();
  const findReferences = vi.fn().mockReturnValue(pending.promise);
  const {view} = setUp(findReferences, announce);
  view.focus();
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  expect(findReferences).toHaveBeenCalledOnce();
  const dispatch = vi.spyOn(view, 'dispatch');
  view.destroy();

  pending.resolve(FOUND);
  await pending.promise;
  await settleEditor();

  expect(dispatch).not.toHaveBeenCalled();
  expect(announce).not.toHaveBeenCalled();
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

/** @sideEffect Mounts references over a controllable checker response. */
function setUp(findReferences: CellLanguageService['findReferences'], announce = vi.fn()) {
  const revealReference = vi.fn();
  const parent = document.createElement('div');
  document.body.append(parent);
  const service = {findReferences, revealReference} as unknown as CellLanguageService;
  const view = new EditorView({
    parent,
    state: EditorState.create({doc: 'speed', extensions: symbolReferences(service, announce)})
  });
  onTestFinished(() => {
    if (view.dom.isConnected) {
      view.destroy();
    }
    parent.remove();
  });
  return {view, revealReference, parent};
}
