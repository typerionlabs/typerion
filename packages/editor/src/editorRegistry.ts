import type {CellSpan} from '@typerionlabs/compiler';

import type {CellEditorView} from '#/cellEditorView.ts';

/*
 * Types.
 */

/** The page's loaded cell editors by cell name, and what waits for an editor that hasn't loaded. */
export type EditorRegistry = {
  /** A cell's editor loaded, or went with `undefined`. What waited for it happens now. */
  readonly attach: (cellName: string, view: CellEditorView | undefined) => void;
  readonly find: (cellName: string) => CellEditorView | undefined;
  /** Shows `span` in the cell's editor, now or once it loads. Returns whether it waits. */
  readonly reveal: (cellName: string, span: CellSpan) => 'shown' | 'waiting';
  readonly subscribeToReveals: (cellName: string, listener: () => void) => () => void;
  /** Gives the cell's editor the focus once it loads, as a new cell's does. */
  readonly focusOnLoad: (cellName: string) => void;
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
  const views = new Map<string, CellEditorView>();
  const reveals = new Map<string, CellSpan>();
  const registrations = new Map<string, RevealRegistration>();
  const waiting: {focus: FocusTarget | undefined} = {focus: undefined};

  /** @sideEffect Consumes only this target's pending focus. */
  function takeFocus(target: FocusTarget): 'focus' | 'select' {
    if (waiting.focus !== target) {
      return 'select';
    }
    waiting.focus = undefined;
    return 'focus';
  }

  return {
    attach: (cellName, view) => {
      if (view === undefined) {
        views.delete(cellName);
        return;
      }
      views.set(cellName, view);
      const reveal = reveals.get(cellName);
      reveals.delete(cellName);
      const intent = takeFocus(cellName);
      if (reveal !== undefined) {
        view.reveal(reveal, intent);
      } else if (intent === 'focus') {
        view.focus();
      }
    },
    find: cellName => views.get(cellName),
    subscribeToReveals: (cellName, listener) => {
      const registration = {cellName, listener};
      registrations.set(cellName, registration);
      if (reveals.has(cellName)) {
        listener();
      }
      return () => {
        if (registrations.get(registration.cellName) === registration) {
          registrations.delete(registration.cellName);
        }
      };
    },
    reveal: (cellName, span) => {
      waiting.focus = cellName;
      const view = views.get(cellName);
      if (view !== undefined) {
        view.reveal(span, takeFocus(cellName));
        return 'shown';
      }
      reveals.set(cellName, span);
      registrations.get(cellName)?.listener();
      return 'waiting';
    },
    focusOnLoad: cellName => {
      waiting.focus = cellName;
      const view = views.get(cellName);
      if (view !== undefined) {
        takeFocus(cellName);
        view.focus();
        return;
      }
      registrations.get(cellName)?.listener();
    },
    claimFocus: owner => {
      waiting.focus = owner;
    },
    consumeFocus: takeFocus,
    cancelPendingFocus: () => {
      waiting.focus = undefined;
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
      const registration = registrations.get(from);
      registrations.delete(from);
      if (registration !== undefined) {
        registration.cellName = to;
        registrations.set(to, registration);
      }
      if (waiting.focus === from) {
        waiting.focus = to;
      }
    }
  };
}
