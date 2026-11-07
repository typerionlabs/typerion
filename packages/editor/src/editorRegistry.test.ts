import {expect, test, vi} from 'vitest';

import type {CellEditorView} from '#/cellEditorView.ts';
import {createEditorRegistry} from '#/editorRegistry.ts';

/*
 * Tests.
 */

test('a pending reveal and focus follow a renamed cell before its editor loads', () => {
  const registry = createEditorRegistry();
  const view = createView();
  registry.reveal('before', {from: 3, to: 8});
  registry.focusOnLoad('before');
  registry.rename('before', 'after');

  registry.attach('after', view);

  expect(view.reveal).toHaveBeenCalledExactlyOnceWith({from: 3, to: 8});
  expect(view.focus).toHaveBeenCalledOnce();
  registry.attach('after', undefined);
  const replacement = createView();
  registry.attach('after', replacement);
  expect(replacement.reveal).not.toHaveBeenCalled();
  expect(replacement.focus).not.toHaveBeenCalled();
});

test('focusOnLoad focuses an already loaded editor without leaving a pending focus', () => {
  const registry = createEditorRegistry();
  const first = createView();
  registry.attach('first', first);
  registry.focusOnLoad('first');
  expect(first.focus).toHaveBeenCalledOnce();

  registry.attach('first', undefined);
  const replacement = createView();
  registry.attach('first', replacement);
  expect(replacement.focus).not.toHaveBeenCalled();
});

test('renaming a loaded editor moves lookup and reveal to its new name', () => {
  const registry = createEditorRegistry();
  const view = createView();
  registry.attach('before', view);
  registry.rename('before', 'after');

  expect(registry.find('before')).toBeUndefined();
  expect(registry.find('after')).toBe(view);
  expect(registry.reveal('after', {from: 1, to: 4})).toBe('shown');
  expect(view.reveal).toHaveBeenCalledWith({from: 1, to: 4});
});

/*
 * Helpers.
 */

function createView(): CellEditorView {
  return {
    relabel: vi.fn(),
    showProblems: vi.fn(),
    applyEdits: vi.fn(),
    reveal: vi.fn(),
    focus: vi.fn(),
    destroy: vi.fn()
  };
}
