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
  /** Gives the cell's editor the focus once it loads, as a new cell's does. */
  readonly focusOnLoad: (cellName: string) => void;
  /** Follows a cell to its new name. */
  readonly rename: (from: string, to: string) => void;
};

/*
 * Helpers.
 */

/** @sideEffect The returned registry focuses and scrolls the editors it holds. */
export function createEditorRegistry(): EditorRegistry {
  const views = new Map<string, CellEditorView>();
  const reveals = new Map<string, CellSpan>();
  const waiting: {focus: string | undefined} = {focus: undefined};
  return {
    attach: (cellName, view) => {
      if (view === undefined) {
        views.delete(cellName);
        return;
      }
      views.set(cellName, view);
      const reveal = reveals.get(cellName);
      reveals.delete(cellName);
      if (reveal !== undefined) {
        view.reveal(reveal);
      }
      if (waiting.focus === cellName) {
        waiting.focus = undefined;
        view.focus();
      }
    },
    find: cellName => views.get(cellName),
    reveal: (cellName, span) => {
      const view = views.get(cellName);
      if (view !== undefined) {
        view.reveal(span);
        return 'shown';
      }
      reveals.set(cellName, span);
      return 'waiting';
    },
    focusOnLoad: cellName => {
      const view = views.get(cellName);
      if (view !== undefined) {
        waiting.focus = undefined;
        view.focus();
        return;
      }
      waiting.focus = cellName;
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
      if (waiting.focus === from) {
        waiting.focus = to;
      }
    }
  };
}
