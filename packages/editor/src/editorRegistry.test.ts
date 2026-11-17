import {expect, test, vi} from 'vitest';

import {createEditorRegistry} from '#/editorRegistry.ts';
import type {CellSourceView} from '#/types/source.ts';

/*
 * Tests.
 */

test('a renamed deferred request is not replayed when its editor remounts', () => {
  const registry = createEditorRegistry();
  const view = createView();
  registry.reveal('before', {from: 3, to: 8});
  registry.focusOnLoad('before');
  registry.rename('before', 'after');

  registry.attach('after', view);

  expect(vi.mocked(view.reveal).mock.calls.map(([, intent]) => intent)).toEqual(['focus']);
  expect(registry.find('after')).toBe(view);
  registry.attach('after', undefined);
  const replacement = createView();
  registry.attach('after', replacement);
  expect(registry.find('after')).toBe(replacement);
});

test('renaming a loaded editor moves lookup and reveal to its new name', () => {
  const registry = createEditorRegistry();
  const view = createView();
  registry.attach('before', view);
  registry.rename('before', 'after');

  expect(registry.find('before')).toBeUndefined();
  expect(registry.find('after')).toBe(view);
  expect(registry.reveal('after', {from: 1, to: 4})).toBe('shown');
});

test('metadata focus owns no cell name and survives an older cell attachment', () => {
  const registry = createEditorRegistry();
  const owner = Symbol('sources');
  const view = createView();
  registry.reveal('sources', {from: 3, to: 8});
  registry.claimFocus(owner);
  registry.attach('sources', view);

  expect(vi.mocked(view.reveal).mock.calls.map(([, intent]) => intent)).toEqual(['select']);
  expect(registry.consumeFocus(owner)).toBe('focus');
  expect(registry.consumeFocus(owner)).toBe('select');
});

test('new cell navigation and gestures retire older metadata focus', () => {
  const registry = createEditorRegistry();
  const owner = Symbol('sources');
  registry.claimFocus(owner);
  registry.focusOnLoad('calculation');
  expect(registry.consumeFocus(owner)).toBe('select');

  registry.claimFocus(owner);
  registry.cancelPendingFocus();
  expect(registry.consumeFocus(owner)).toBe('select');
});

test.each([
  ['older', 'newer'],
  ['newer', 'older']
] as const)('only the latest reveal focuses when views attach %s then %s', (first, second) => {
  const registry = createEditorRegistry();
  const older = createView();
  const newer = createView();
  const views = {older, newer};
  registry.reveal('older', {from: 1, to: 3});
  registry.reveal('newer', {from: 5, to: 8});

  registry.attach(first, views[first]);
  registry.attach(second, views[second]);

  expect(older.reveal).toHaveBeenCalledExactlyOnceWith({from: 1, to: 3}, 'select');
  expect(newer.reveal).toHaveBeenCalledExactlyOnceWith({from: 5, to: 8}, 'focus');
});

test('a new gesture retires pending focus without losing the remembered selection', () => {
  const registry = createEditorRegistry();
  const view = createView();
  registry.reveal('cell', {from: 2, to: 6});

  registry.cancelPendingFocus();
  registry.attach('cell', view);

  expect(view.reveal).toHaveBeenCalledExactlyOnceWith({from: 2, to: 6}, 'select');
  expect(view.focus).not.toHaveBeenCalled();
});

test('navigation to a loaded editor retires an older deferred reveal', () => {
  const registry = createEditorRegistry();
  const older = createView();
  const loaded = createView();
  registry.reveal('older', {from: 1, to: 2});
  registry.attach('loaded', loaded);
  registry.focusOnLoad('loaded');
  registry.attach('older', older);

  expect(loaded.focus).toHaveBeenCalledOnce();
  expect(older.reveal).toHaveBeenCalledExactlyOnceWith({from: 1, to: 2}, 'select');
});

test('an attachment consumes its focus intent before dispatch can request another', () => {
  const registry = createEditorRegistry();
  const next = createView();
  const first: CellSourceView = {
    ...createView(),
    reveal: vi.fn(() => registry.focusOnLoad('next'))
  };
  registry.reveal('first', {from: 1, to: 2});
  registry.attach('first', first);
  registry.attach('next', next);

  expect(next.focus).toHaveBeenCalledOnce();
});

test('a focus waiting for its editor yields to a field the author reached meanwhile', () => {
  const registry = createEditorRegistry();
  const view = createView();
  const author = {isElsewhere: false};
  registry.focusOnLoad('first', () => author.isElsewhere);

  author.isElsewhere = true;
  registry.attach('first', view);

  expect(view.focus).not.toHaveBeenCalled();
});

test('a restore waits for its editor, then selects quietly and focuses, which scrolls nothing', () => {
  const registry = createEditorRegistry();
  const view = createView();
  registry.restoreOnLoad('kept', {from: 4, to: 2});

  registry.attach('kept', view);

  expect(view.reveal).toHaveBeenCalledExactlyOnceWith({from: 4, to: 2}, 'select');
  expect(view.focus).toHaveBeenCalledOnce();
  const remounted = createView();
  registry.attach('kept', remounted);
  expect(remounted.focus).not.toHaveBeenCalled();
});

test('a gesture before the editor loads drops its restore', () => {
  const registry = createEditorRegistry();
  const view = createView();
  registry.restoreOnLoad('kept', {from: 4, to: 2});
  registry.cancelPendingFocus();

  registry.attach('kept', view);

  expect(view.reveal).not.toHaveBeenCalled();
  expect(view.focus).not.toHaveBeenCalled();
});

test('a restore consumes the reveal and focus that waited for its editor, so a remount replays neither', () => {
  const registry = createEditorRegistry();
  const view = createView();
  registry.reveal('kept', {from: 1, to: 3});
  registry.focusOnLoad('kept');
  registry.restoreOnLoad('kept', {from: 4, to: 2});
  registry.attach('kept', view);
  registry.attach('kept', undefined);

  const remounted = createView();
  registry.attach('kept', remounted);

  expect(view.reveal).toHaveBeenCalledExactlyOnceWith({from: 4, to: 2}, 'select');
  expect(remounted.reveal).not.toHaveBeenCalled();
  expect(remounted.focus).not.toHaveBeenCalled();
});

test('prose and editor listeners both follow a rename and unsubscribe independently', () => {
  const registry = createEditorRegistry();
  const prose = vi.fn();
  const editor = vi.fn();
  const stopProse = registry.subscribeToReveals('before', prose);
  const stopEditor = registry.subscribeToReveals('before', editor);
  registry.rename('before', 'after');
  registry.reveal('before', {from: 0, to: 1});
  expect(prose).not.toHaveBeenCalled();
  expect(editor).not.toHaveBeenCalled();

  registry.reveal('after', {from: 2, to: 4});
  expect(prose).toHaveBeenCalledOnce();
  expect(editor).toHaveBeenCalledOnce();
  stopProse();
  registry.reveal('after', {from: 4, to: 6});
  expect(prose).toHaveBeenCalledOnce();
  expect(editor).toHaveBeenCalledTimes(2);
  stopEditor();
  registry.reveal('after', {from: 6, to: 8});
  expect(editor).toHaveBeenCalledTimes(2);
});

test.each(['focus', 'restore'] as const)('a late editor subscription hears a pending %s request', request => {
  const registry = createEditorRegistry();
  if (request === 'focus') {
    registry.focusOnLoad('cell');
  } else {
    registry.restoreOnLoad('cell', {from: 1, to: 3});
  }
  const listener = vi.fn();
  registry.subscribeToReveals('cell', listener);
  expect(listener).toHaveBeenCalledOnce();
  const view = createView();
  registry.attach('cell', view);
  expect(view.focus).toHaveBeenCalledOnce();
  if (request === 'restore') {
    expect(view.reveal).toHaveBeenCalledExactlyOnceWith({from: 1, to: 3}, 'select');
  }
});

/*
 * Helpers.
 */

function createView(): CellSourceView {
  return {
    applyEdits: vi.fn(),
    reveal: vi.fn(),
    focus: vi.fn(),
    replaceSource: vi.fn(),
    readSelection: vi.fn()
  };
}
