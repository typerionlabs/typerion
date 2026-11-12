import {useEffect, useEffectEvent, useRef} from 'react';
import type {RefObject} from 'react';

import {readFrameHeight, rememberFrameHeight} from '#/lib/frameHeights.ts';
import type {FrameHeightPlace} from '#/lib/frameHeights.ts';

/**
 * A frame's box holds the height its frame last drew at here until the frame reports, so the page below
 * doesn't jump when it draws, and each `height` the frame settles at is remembered for the next visit.
 * The reserved height is set on the box as `variable`, since it is layout alone.
 * @sideEffect Reads and writes remembered heights, and sets a style on the box.
 */
export function useReservedHeight(
  frame: Pick<FrameHeightPlace, 'kind' | 'mode' | 'cellName'>,
  variable: string,
  height: number | undefined
): RefObject<HTMLElement | null> {
  const boxRef = useRef<HTMLElement>(null);
  const readPlace = (): FrameHeightPlace | undefined => {
    const columnWidth = boxRef.current?.clientWidth;
    if (columnWidth === undefined || columnWidth === 0) {
      return undefined;
    }
    return {...frame, page: window.location.pathname, columnWidth};
  };
  const reserve = useEffectEvent(() => {
    const place = readPlace();
    const height = place === undefined ? undefined : readFrameHeight(place);
    if (height !== undefined) {
      boxRef.current?.style.setProperty(variable, `${height}px`);
    }
  });
  useEffect(() => {
    reserve();
  }, [frame.cellName]);
  const remember = useEffectEvent((settled: number) => {
    const place = readPlace();
    if (place !== undefined) {
      rememberFrameHeight(place, settled);
    }
  });
  useEffect(() => {
    if (height !== undefined) {
      remember(height);
    }
  }, [height]);
  return boxRef;
}
