import {createContext, useContext, useEffect, useRef} from 'react';

import {scrollToFragment} from '#/lib/fragmentNavigation.ts';

/*
 * Constants.
 */

const CELL_ANCHOR_PREFIX = 'cell-';

export const CellPlaceContext = createContext<((cell: HTMLElement) => void) | undefined>(undefined);

/*
 * Hooks.
 */

/**
 * A cell's fragment target, corrected after mount when the browser's first jump preceded its layout.
 * A rename changes the target without moving the person's place.
 * @sideEffect Scrolls the initially linked cell into view.
 */
export function useCellAnchor<Element extends HTMLElement>(cellName: string) {
  const ref = useRef<Element>(null);
  const restorePlace = useContext(CellPlaceContext);
  useEffect(() => {
    const cell = ref.current;
    if (cell !== null && cell.ownerDocument.defaultView?.location.hash === `#${cell.id}`) {
      scrollToFragment(cell);
    }
  }, []);
  useEffect(() => {
    const cell = ref.current;
    if (cell !== null) {
      restorePlace?.(cell);
    }
  }, [restorePlace]);
  return {id: computeCellAnchor(cellName), ref};
}

/*
 * Helpers.
 */

export function computeCellAnchor(cellName: string): string {
  return `${CELL_ANCHOR_PREFIX}${cellName}`;
}

export function readAnchorCellName(hash: string): string | undefined {
  const anchor = hash.startsWith('#') ? hash.slice(1) : hash;
  return anchor.startsWith(CELL_ANCHOR_PREFIX) ? anchor.slice(CELL_ANCHOR_PREFIX.length) : undefined;
}
