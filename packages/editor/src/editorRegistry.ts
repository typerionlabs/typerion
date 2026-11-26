import type {CellSpan} from '@typerionlabs/compiler';

import type {CellSourceView} from '#/types/source.ts';

/*
 * Types.
 */

/** The page's loaded cell editors by cell name, and what waits for an editor that hasn't loaded. */
export type EditorRegistry = {
  /** A cell's editor loaded, or went with `undefined`. What waited for it happens now. */
  readonly attach: (cellName: string, view: CellSourceView | undefined) => void;
  readonly find: (cellName: string) => CellSourceView | undefined;
  /** Shows `span` in the cell's editor, now or once it loads. Returns whether it waits. */
  readonly reveal: (cellName: string, span: CellSpan) => 'shown' | 'waiting';
  readonly subscribeToReveals: (cellName: string, listener: () => void) => () => void;
  /**
   * Gives the cell's editor the focus once it loads. `checkIsElsewhere` can keep the author's newer
   * focus, and `onFocus` runs only after this request actually focuses an editor.
   */
  readonly focusOnLoad: (cellName: string, checkIsElsewhere?: () => boolean, onFocus?: () => void) => void;
  /**
   * Puts back a selection and the focus in the cell's editor once it loads, without scrolling, so a
   * rebuilt page holds the reader where they were. A person's gesture before then drops it.
   */
  readonly restoreOnLoad: (cellName: string, selection: CellSpan) => void;
  /** Reserves deferred focus for a source editor outside the cell map. */
  readonly claimFocus: (owner: symbol) => void;
  /** Takes this owner's focus without disturbing a newer owner. */
  readonly consumeFocus: (owner: symbol) => 'focus' | 'select';
  /** Retires deferred focus while keeping each editor's pending selection. */
  readonly cancelPendingFocus: () => void;
  /** Follows a cell to its new name. */
  readonly rename: (from: string, to: string) => void;
};

type FocusTarget = string | symbol;

type RevealRegistration = {cellName: string; readonly listener: () => void};

/*
 * Helpers.
 */

/** @sideEffect The returned registry focuses and scrolls the editors it holds. */
export function createEditorRegistry(): EditorRegistry {
  const views = new Map<string, CellSourceView>();
  const reveals = new Map<string, CellSpan>();
  const registrations = new Map<string, Set<RevealRegistration>>();
  const waiting: {
    focus: FocusTarget | undefined;
    checkIsElsewhere: (() => boolean) | undefined;
    onFocus: (() => void) | undefined;
    restore: {cellName: string; selection: CellSpan} | undefined;
  } = {focus: undefined, checkIsElsewhere: undefined, onFocus: undefined, restore: undefined};

  /** @sideEffect Selects quietly, then focuses, which scrolls nothing. */
  function restore(view: CellSourceView, selection: CellSpan): void {
    waiting.restore = undefined;
    view.reveal(selection, 'select');
    view.focus();
  }

  /** @sideEffect Replaces whatever focus waited before. */
  function awaitFocus(
    target: FocusTarget | undefined,
    checkIsElsewhere?: () => boolean,
    onFocus?: () => void
  ): void {
    waiting.focus = target;
    waiting.checkIsElsewhere = checkIsElsewhere;
    waiting.onFocus = onFocus;
  }

  /** @sideEffect Consumes only this target's pending focus. */
  function takeFocus(target: FocusTarget): 'focus' | 'select' {
    if (waiting.focus !== target) {
      return 'select';
    }
    const isElsewhere = waiting.checkIsElsewhere?.() === true;
    awaitFocus(undefined);
    return isElsewhere ? 'select' : 'focus';
  }

  /** @sideEffect Wakes every surface waiting for this cell's editor. */
  function notify(cellName: string): void {
    for (const registration of registrations.get(cellName) ?? []) {
      registration.listener();
    }
  }

  return {
    attach: (cellName, view) => {
      if (view === undefined) {
        views.delete(cellName);
        return;
      }
      views.set(cellName, view);
      if (waiting.restore?.cellName === cellName) {
        // The restore stands in for whatever else waited for this editor.
        reveals.delete(cellName);
        takeFocus(cellName);
        restore(view, waiting.restore.selection);
        return;
      }
      const reveal = reveals.get(cellName);
      reveals.delete(cellName);
      const onFocus = waiting.onFocus;
      const intent = takeFocus(cellName);
      if (reveal !== undefined) {
        view.reveal(reveal, intent);
      } else if (intent === 'focus') {
        view.focus();
      }
      if (intent === 'focus') {
        onFocus?.();
      }
    },
    find: cellName => views.get(cellName),
    subscribeToReveals: (cellName, listener) => {
      const registration = {cellName, listener};
      const listeners = registrations.get(cellName) ?? new Set<RevealRegistration>();
      listeners.add(registration);
      registrations.set(cellName, listeners);
      if (reveals.has(cellName) || waiting.focus === cellName || waiting.restore?.cellName === cellName) {
        listener();
      }
      return () => {
        const current = registrations.get(registration.cellName);
        current?.delete(registration);
        if (current?.size === 0) {
          registrations.delete(registration.cellName);
        }
      };
    },
    reveal: (cellName, span) => {
      awaitFocus(cellName);
      const view = views.get(cellName);
      if (view !== undefined) {
        view.reveal(span, takeFocus(cellName));
        return 'shown';
      }
      reveals.set(cellName, span);
      notify(cellName);
      return 'waiting';
    },
    focusOnLoad: (cellName, checkIsElsewhere, onFocus) => {
      awaitFocus(cellName, checkIsElsewhere, onFocus);
      const view = views.get(cellName);
      if (view !== undefined) {
        if (takeFocus(cellName) === 'focus') {
          view.focus();
          onFocus?.();
        }
        return;
      }
      notify(cellName);
    },
    restoreOnLoad: (cellName, selection) => {
      const view = views.get(cellName);
      if (view !== undefined) {
        restore(view, selection);
        return;
      }
      waiting.restore = {cellName, selection};
      notify(cellName);
    },
    claimFocus: owner => {
      awaitFocus(owner);
    },
    consumeFocus: takeFocus,
    cancelPendingFocus: () => {
      awaitFocus(undefined);
      waiting.restore = undefined;
    },
    rename: (from, to) => {
      const view = views.get(from);
      views.delete(from);
      if (view !== undefined) {
        views.set(to, view);
      }
      const reveal = reveals.get(from);
      reveals.delete(from);
      if (reveal !== undefined) {
        reveals.set(to, reveal);
      }
      const listeners = registrations.get(from);
      registrations.delete(from);
      if (listeners !== undefined) {
        const destination = registrations.get(to) ?? new Set<RevealRegistration>();
        for (const registration of listeners) {
          registration.cellName = to;
          destination.add(registration);
        }
        registrations.set(to, destination);
      }
      if (waiting.focus === from) {
        waiting.focus = to;
      }
    }
  };
}
