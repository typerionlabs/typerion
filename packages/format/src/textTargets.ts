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
  return `cell-${cellName}`;
}
