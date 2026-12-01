/*
 * Constants.
 */

const CELL_ANCHOR_PREFIX = 'cell-';

/*
 * Helpers.
 */

/** Stable notebook-scoped targets shared by prose and the notebook's source/note registry. */
export function computeTextMarkId(kind: 'source' | 'note', number: number, idPrefix?: string): string {
  const id = `${kind}-${number}`;
  return idPrefix === undefined ? id : `${idPrefix}-${id}`;
}

export function computeTextNoteReferenceId(
  anchorPrefix: string,
  noteNumber: number,
  occurrence: number,
  idPrefix?: string
): string {
  const id = `${anchorPrefix}-note-ref-${noteNumber}-${occurrence}`;
  return idPrefix === undefined ? id : `${idPrefix}-${id}`;
}

export function computeCellAnchor(cellName: string): string {
  return `${CELL_ANCHOR_PREFIX}${cellName}`;
}

export function readAnchorCellName(hash: string): string | undefined {
  const anchor = hash.startsWith('#') ? hash.slice(1) : hash;
  return anchor.startsWith(CELL_ANCHOR_PREFIX) ? anchor.slice(CELL_ANCHOR_PREFIX.length) : undefined;
}
