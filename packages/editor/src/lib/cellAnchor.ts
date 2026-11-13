import {useEffect, useRef} from 'react';

/**
 * A cell's fragment target, corrected after mount when the browser's first jump preceded its layout.
 * A rename changes the target without moving the person's place.
 * @sideEffect Scrolls the initially linked cell into view.
 */
export function useCellAnchor<Element extends HTMLElement>(cellName: string) {
  const ref = useRef<Element>(null);
  useEffect(() => {
    const cell = ref.current;
    if (cell !== null && cell.ownerDocument.defaultView?.location.hash === `#${cell.id}`) {
      cell.scrollIntoView({block: 'start'});
    }
  }, []);
  return {id: `cell-${cellName}`, ref};
}
