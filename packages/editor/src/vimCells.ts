/*
 * How Vim's `j` and `k` cross from one cell to the next: from a code or text cell's editor, or a data
 * cell's grid, to the one beside it in the notebook's order. The one left hands the one reached an
 * event saying which edge to land on and the column it left from, and the one reached takes the focus.
 */

/*
 * Types.
 */

/** Toward the cell below, or the one above. */
export type VimDirection = 'next' | 'previous';

/**
 * A column to keep: a character's in an editor's line, or a field's in a grid's row. Each keeps only
 * its own kind, and starts a line or a row at its start for the other.
 */
export type VimColumn = {readonly unit: 'character' | 'field'; readonly index: number};

/** Where a cell reached by `j` or `k` puts its focus: its first line or row, or its last. */
export type VimEntry = {readonly edge: 'first' | 'last'; readonly column: VimColumn};

/*
 * Constants.
 */

/** The event a cell reached by `j` or `k` hears, with a `VimEntry` as its detail. */
export const VIM_ENTER_EVENT = 'typerion-vim-enter';

/**
 * Everything `j` and `k` move between: each code or text cell's own editor, and each data cell's grid.
 * Never a view's shell or the sources, which follow the cells.
 */
const VIM_CELL_SELECTOR = [
  '.cm-content[aria-label^="Source of cell "]',
  '.cm-content[aria-label^="Text of cell "]',
  // An editor not made yet, in a long notebook, whose stand-in makes it as `j` or `k` arrives.
  '[data-editor-stand-in][aria-label^="Source of cell "]',
  '[data-grid-stand-in][aria-label^="Data of cell "]',
  '[role="grid"][aria-label^="Data of cell "]'
].join(', ');

/*
 * Helpers.
 */

/**
 * Hands the focus to the cell beside `from`, which is an editor's content or a grid. False when there
 * is none, so the key stays where it is.
 * @sideEffect Dispatches `VIM_ENTER_EVENT` on the cell reached.
 */
export function moveToNeighborCell(from: Element, direction: VimDirection, column: VimColumn): boolean {
  const cells = [...from.ownerDocument.querySelectorAll(VIM_CELL_SELECTOR)];
  const index = cells.indexOf(from);
  if (index === -1) {
    return false;
  }
  const neighbor = cells[direction === 'next' ? index + 1 : index - 1];
  if (neighbor === undefined) {
    return false;
  }
  const entry: VimEntry = {edge: direction === 'next' ? 'first' : 'last', column};
  if (neighbor instanceof HTMLElement) {
    neighbor.focus({preventScroll: true});
  }
  neighbor.dispatchEvent(new CustomEvent<VimEntry>(VIM_ENTER_EVENT, {detail: entry}));
  return true;
}

/** The column a cell reached keeps, in its own `unit`, or its start. */
export function readEntryColumn(entry: VimEntry, unit: VimColumn['unit']): number {
  return entry.column.unit === unit ? entry.column.index : 0;
}
