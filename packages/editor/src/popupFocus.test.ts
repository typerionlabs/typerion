import {EditorView} from '@codemirror/view';
import {expect, onTestFinished, test, vi} from 'vitest';

import {watchPopupFocus} from '#/popupFocus.ts';

/*
 * Tests.
 */

test('popup redraw cancels an already queued focus dismissal', async () => {
  const {root, view, outside} = setUp();
  const close = vi.fn();
  const stop = watchPopupFocus(root, view, close);
  root.dispatchEvent(new FocusEvent('focusout', {relatedTarget: outside}));

  stop();
  await Promise.resolve();

  expect(close).not.toHaveBeenCalled();
});

test('focus may move between the popup and editor but leaving both dismisses after the update', async () => {
  const {root, view, outside} = setUp();
  const close = vi.fn();
  const stop = watchPopupFocus(root, view, close);
  onTestFinished(stop);
  root.dispatchEvent(new FocusEvent('focusout', {relatedTarget: view.contentDOM}));
  view.contentDOM.dispatchEvent(new FocusEvent('focusout', {relatedTarget: root}));
  await Promise.resolve();
  expect(close).not.toHaveBeenCalled();

  root.dispatchEvent(new FocusEvent('focusout', {relatedTarget: outside}));
  expect(close).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(close).toHaveBeenCalledOnce();
});

test('Tab returns to code and button presses preserve the pending click', () => {
  const {root, view} = setUp();
  const close = vi.fn();
  onTestFinished(watchPopupFocus(root, view, close));
  const button = document.createElement('button');
  root.append(button);
  const press = new MouseEvent('mousedown', {bubbles: true, cancelable: true});
  button.dispatchEvent(press);
  expect(press.defaultPrevented).toBe(true);
  const tab = new KeyboardEvent('keydown', {key: 'Tab', bubbles: true, cancelable: true});
  root.dispatchEvent(tab);

  expect(tab.defaultPrevented).toBe(true);
  expect(close).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(view.contentDOM);
});

/*
 * Helpers.
 */

/** @sideEffect Mounts focus targets in a real browser document. */
function setUp() {
  const parent = document.createElement('div');
  const root = document.createElement('div');
  const outside = document.createElement('button');
  document.body.append(parent, root, outside);
  const view = new EditorView({parent});
  view.focus();
  onTestFinished(() => {
    view.destroy();
    parent.remove();
    root.remove();
    outside.remove();
  });
  return {root, view, outside};
}
