/*
 * Focus for a popup an editor opens beside its code, such as the rename field or the references list.
 * The popup closes once focus leaves both it and the editor, as a click elsewhere or Tab moves it, and
 * focus stays wherever it went. Tab and Escape inside the popup return focus to the editor. A press on one
 * of its buttons leaves focus where it is, since Safari focuses no button it presses and would otherwise
 * close the popup before the button's click arrives.
 */

import type {EditorView} from '@codemirror/view';

/*
 * Helpers.
 */

/**
 * Closes the popup at `root` when focus leaves it for anywhere but the popup itself, through `close`,
 * which is a no-op once the popup is closed. Another window taking focus leaves the popup open.
 * @sideEffect Listens to focus and presses on `root` and the editor, and returns how to stop.
 */
export function watchPopupFocus(root: HTMLElement, view: EditorView, close: () => void): () => void {
  const subscription = {isActive: true};
  const onFocusOut = (event: FocusEvent): void => {
    const target = event.relatedTarget;
    if (target instanceof Node && (root.contains(target) || view.contentDOM.contains(target))) {
      return;
    }
    if (!root.ownerDocument.hasFocus()) {
      return;
    }
    // Focus leaves as the editor updates, which can't take a new transaction until it's done.
    queueMicrotask(() => {
      if (subscription.isActive) {
        close();
      }
    });
  };
  const onMouseDown = (event: MouseEvent): void => {
    if (event.target instanceof Element && event.target.closest('button') !== null) {
      event.preventDefault();
    }
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab') {
      return;
    }
    event.preventDefault();
    close();
    view.focus();
  };
  root.addEventListener('focusout', onFocusOut);
  root.addEventListener('mousedown', onMouseDown);
  root.addEventListener('keydown', onKeyDown);
  view.contentDOM.addEventListener('focusout', onFocusOut);
  return () => {
    subscription.isActive = false;
    root.removeEventListener('focusout', onFocusOut);
    root.removeEventListener('mousedown', onMouseDown);
    root.removeEventListener('keydown', onKeyDown);
    view.contentDOM.removeEventListener('focusout', onFocusOut);
  };
}
