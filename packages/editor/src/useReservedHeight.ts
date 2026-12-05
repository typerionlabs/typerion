import {useEffect, useEffectEvent, useLayoutEffect, useRef} from 'react';
import type {RefObject} from 'react';

import {readFrameHeight, rememberFrameHeight} from '#/lib/frameHeights.ts';
import type {FrameHeightPlace} from '#/lib/frameHeights.ts';
import type {FrameSizing} from '#/RecordedHeight.tsx';

/**
 * A frame's box holds the height its frame last drew at here until the frame reports, so the page below
 * doesn't jump when it draws, and each `height` the frame settles at is remembered for the next visit.
 * A frame with a `recorded` sizing holds that instead: the record is of the page as it is now, and a
 * memory may be of an older version, or of a nearby width. The reserved height is set on the box as
 * `variable`, since it is layout alone.
 * @sideEffect Reads and writes remembered heights, and sets a style on the box.
 */
export function useReservedHeight(
  frame: Pick<FrameHeightPlace, 'kind' | 'mode' | 'cellName'>,
  variable: string,
  height: number | undefined,
  recorded: FrameSizing | undefined
): RefObject<HTMLElement | null> {
  const boxRef = useRef<HTMLElement>(null);
  const readPlace = (): FrameHeightPlace | undefined => {
    const columnWidth = boxRef.current?.clientWidth;
    if (columnWidth === undefined || columnWidth === 0) {
      return undefined;
    }
    return {...frame, page: window.location.pathname, columnWidth};
  };
  const isRecorded = recorded !== undefined;
  const reserve = useEffectEvent(() => {
    if (isRecorded) {
      boxRef.current?.style.removeProperty(variable);
      return;
    }
    const place = readPlace();
    const height = place === undefined ? undefined : readFrameHeight(place);
    if (height !== undefined) {
      boxRef.current?.style.setProperty(variable, `${height}px`);
    }
  });
  useLayoutEffect(() => {
    reserve();
  }, [frame.cellName, isRecorded]);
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
