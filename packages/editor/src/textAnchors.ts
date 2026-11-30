import {holdInPlace, scrollToFragment} from '#/lib/fragmentNavigation.ts';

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

/** @sideEffect Follows note links locally and heading links with a shareable browser fragment. */
export function followTextAnchor(event: MouseEvent, root: HTMLElement): void {
  if (!checkCanFollowTextAnchor(event) || !(event.target instanceof Element)) {
    return;
  }
  const link = event.target.closest<HTMLAnchorElement>('a[data-text-target], a[href^="#"]');
  if (link === null || !root.contains(link)) {
    return;
  }
  const targetId = link.getAttribute('data-text-target');
  const heading = targetId === null ? findLinkedHeading(root, link.hash) : undefined;
  const target = targetId === null ? heading : root.ownerDocument.getElementById(targetId);
  if (targetId === null && heading === undefined) {
    return;
  }
  event.preventDefault();
  if (!(target instanceof HTMLElement)) {
    return;
  }
  if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) {
    target.tabIndex = -1;
  }
  target.focus({preventScroll: true});
  if (heading !== undefined) {
    const view = root.ownerDocument.defaultView;
    view?.history.pushState(view.history.state, '', link.hash);
    scrollToFragment(heading);
    holdInPlace(heading.closest('article') ?? root, heading);
    return;
  }
  target.scrollIntoView({block: link.classList.contains('note-backlink') ? 'start' : 'nearest'});
}

/** @sideEffect Corrects a heading fragment once prepared prose and fonts have reached the page. */
export function restoreHeadingFragment(root: HTMLElement, restored: Set<string>): () => void {
  const pending = new AbortController();
  const view = root.ownerDocument.defaultView;
  const release = {hold: () => {}};
  const restore = (): void => {
    const hash = view?.location.hash ?? '';
    const active = root.ownerDocument.activeElement;
    const target = findLinkedHeading(root, hash);
    if (target === undefined || !root.contains(target)) {
      return;
    }
    void root.ownerDocument.fonts.ready.then(() => {
      if (
        pending.signal.aborted ||
        !target.isConnected ||
        view?.location.hash !== hash ||
        root.ownerDocument.activeElement !== active
      ) {
        return;
      }
      restored.add(hash);
      target.focus({preventScroll: true});
      scrollToFragment(target);
      release.hold();
      release.hold = holdInPlace(target.closest('article') ?? root, target);
    });
  };
  const hash = view?.location.hash ?? '';
  if (!restored.has(hash) && root.contains(findLinkedHeading(root, hash) ?? null)) {
    restore();
  }
  view?.addEventListener('hashchange', restore, {signal: pending.signal});
  return () => {
    pending.abort();
    release.hold();
  };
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
/** Finds only prose headings, leaving cell anchors and missing fragments to native navigation. */
function findLinkedHeading(root: HTMLElement, hash: string): HTMLElement | undefined {
  try {
    const target = root.ownerDocument.getElementById(decodeURIComponent(hash.slice(1)));
    return target instanceof HTMLElement && target.matches('[data-heading]') ? target : undefined;
  } catch {
    return undefined;
  }
}
