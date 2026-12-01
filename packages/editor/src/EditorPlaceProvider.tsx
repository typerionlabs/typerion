import {computeCellAnchor} from '@typerionlabs/format/text-targets';
import {readAnchorCellName} from '@typerionlabs/format/text-targets';
import {useEffect, useRef, useState} from 'react';
import type {ReactNode, RefObject} from 'react';
import * as v from 'valibot';

import {CellPlaceContext} from '#/lib/cellAnchor.ts';
import {checkIsLeaving} from '#/lib/leavingPage.ts';
import type {NotebookStore} from '#/types/host.ts';

/*
 * Types.
 */

type PendingPlace = {
  readonly storageKey: string | undefined;
  readonly store: NotebookStore;
  readonly notebookId: string;
  readonly place: EditorPlace | undefined;
};

/*
 * Constants.
 */

const CELL_SELECTOR = '[id^="cell-"][aria-label^="Cell "]';

/*
 * Schemas.
 */

const editorPlaceSchema = v.strictObject({
  cellName: v.string(),
  offset: v.pipe(v.number(), v.finite())
});

/*
 * Inferred types.
 */

/** A cell's logical reload position, measured from the viewport top. */
export type EditorPlace = v.InferOutput<typeof editorPlaceSchema>;

/*
 * Components.
 */

/** @sideEffect Keeps the mounted draft's place in its caller-owned session key. */
export function EditorPlaceProvider({
  storageKey,
  store,
  notebookId,
  root,
  children
}: {
  readonly storageKey: string | undefined;
  readonly store: NotebookStore;
  readonly notebookId: string;
  readonly root: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}) {
  const [pending, setPending] = useState(() => readPendingPlace(storageKey, store, notebookId));
  const consumed = useRef<EditorPlace | undefined>(undefined);
  const hasCurrentScope =
    pending.storageKey === storageKey && pending.store === store && pending.notebookId === notebookId;
  if (!hasCurrentScope) {
    setPending(
      storageKey === pending.storageKey
        ? {storageKey, store, notebookId, place: undefined}
        : readPendingPlace(storageKey, store, notebookId)
    );
  }
  const place = hasCurrentScope ? pending.place : undefined;
  const targetId = place === undefined ? undefined : computeCellAnchor(place.cellName);

  useEffect(() => {
    if (storageKey === undefined) {
      return undefined;
    }
    const element = root.current;
    const browser = element?.ownerDocument.defaultView;
    if (element === null || browser === null || browser === undefined) {
      throw new Error('The draft has no mounted page for remembering its place.');
    }
    // A departing document can lose media features before `pagehide`, changing its unpainted layout.
    const snapshot = {place: readVisiblePlace(element)};
    const capture = (): void => {
      // A slow departure lays out again before `pagehide`, and that layout is not what the reader saw.
      if (!checkIsLeaving()) {
        snapshot.place = readVisiblePlace(element);
      }
    };
    const remember = (): void => rememberEditorPlace(snapshot.place, browser, storageKey);
    const observer = new ResizeObserver(capture);
    observer.observe(element);
    // A `display: contents` host has no box, so its children report layout changes.
    for (const child of element.children) {
      observer.observe(child);
    }
    browser.addEventListener('scroll', capture, {passive: true});
    browser.addEventListener('pagehide', remember);
    return () => {
      observer.disconnect();
      browser.removeEventListener('scroll', capture);
      browser.removeEventListener('pagehide', remember);
    };
  }, [storageKey, store, notebookId, root]);

  /** @sideEffect Restores the matching cell and consumes the stored place. */
  const restore = (cell: HTMLElement): void => {
    if (
      place === undefined ||
      storageKey === undefined ||
      consumed.current === place ||
      cell.id !== targetId ||
      root.current?.contains(cell) !== true
    ) {
      return;
    }
    const browser = cell.ownerDocument.defaultView;
    if (browser === null || readAnchorCellName(browser.location.hash) !== undefined) {
      return;
    }
    consumed.current = place;
    browser.scrollTo({
      top: browser.scrollY + cell.getBoundingClientRect().top - place.offset,
      behavior: 'instant'
    });
    try {
      browser.sessionStorage.removeItem(storageKey);
    } catch {
      // The consumed place stays guarded in memory if removal is refused.
    }
  };

  return <CellPlaceContext value={place === undefined ? undefined : restore}>{children}</CellPlaceContext>;
}

/*
 * Helpers.
 */

/** A corrupt place starts at the browser's own position instead of breaking the editor. */
export function readEditorPlace(stored: string | undefined): EditorPlace | undefined {
  if (stored === undefined) {
    return undefined;
  }
  try {
    const parsed = v.safeParse(editorPlaceSchema, JSON.parse(stored));
    return parsed.success ? parsed.output : undefined;
  } catch {
    return undefined;
  }
}

/** @sideEffect Reads the page's fragment and sessionStorage. */
function readPendingPlace(
  storageKey: string | undefined,
  store: NotebookStore,
  notebookId: string
): PendingPlace {
  let place: EditorPlace | undefined;
  if (
    storageKey !== undefined &&
    typeof window !== 'undefined' &&
    readAnchorCellName(window.location.hash) === undefined
  ) {
    try {
      place = readEditorPlace(window.sessionStorage.getItem(storageKey) ?? undefined);
    } catch {
      // The browser's own position remains available without storage.
    }
  }
  return {storageKey, store, notebookId, place};
}

/** @sideEffect Reads the first visible cell's layout. */
function readVisiblePlace(root: HTMLElement): EditorPlace | undefined {
  for (const cell of root.querySelectorAll<HTMLElement>(CELL_SELECTOR)) {
    const box = cell.getBoundingClientRect();
    if (box.bottom <= 0) {
      continue;
    }
    const cellName = readAnchorCellName(cell.id);
    if (cellName === undefined) {
      continue;
    }
    return {cellName, offset: box.top};
  }
}

/** @sideEffect Writes the last visible place to sessionStorage. */
function rememberEditorPlace(place: EditorPlace | undefined, browser: Window, storageKey: string): void {
  if (place === undefined) {
    return;
  }
  try {
    browser.sessionStorage.setItem(storageKey, JSON.stringify(place));
  } catch {
    // Without storage, a reload starts at the browser's own position.
  }
}
