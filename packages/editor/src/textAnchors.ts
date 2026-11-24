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

/** @sideEffect Focuses and scrolls managed same-document links without changing browser history. */
export function followTextAnchor(event: MouseEvent, root: HTMLElement): void {
  if (!checkCanFollowTextAnchor(event) || !(event.target instanceof Element)) {
    return;
  }
  const link = event.target.closest<HTMLAnchorElement>('a[data-text-target]');
  if (link === null || !root.contains(link)) {
    return;
  }
  event.preventDefault();
  const targetId = link.getAttribute('data-text-target');
  const target = targetId === null ? undefined : root.ownerDocument.getElementById(targetId);
  if (!(target instanceof HTMLElement)) {
    return;
  }
  if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) {
    target.tabIndex = -1;
  }
  target.focus({preventScroll: true});
  target.scrollIntoView({block: link.classList.contains('note-backlink') ? 'start' : 'nearest'});
}

/** Whether same-document navigation should replace this browser activation. */
export function checkCanFollowTextAnchor(
  event: Pick<MouseEvent, 'defaultPrevented' | 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>
): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}
