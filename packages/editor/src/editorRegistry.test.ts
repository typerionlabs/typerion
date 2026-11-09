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
