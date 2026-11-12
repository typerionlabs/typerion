import {useLayoutEffect, useRef} from 'react';
import type {RefObject} from 'react';

import type {ControlAvailability} from '#/types/controls.ts';

/*
 * Helpers.
 */

/**
 * The availability as last committed, and how many times it has changed. Work that finishes later,
 * such as a timer, a file read or a native dialog, checks it to see that the control is still enabled
 * and was not disabled in between, even if enabled again since. Kept in a layout effect, so it holds
 * from the commit on, before any timer or event can run. Only a change counts: an effect run again for
 * the same availability, as StrictMode and a shown `Activity` do, leaves it as it was.
 * @sideEffect Updates the fence on each change of availability.
 */
export function useAvailabilityFence(
  availability: ControlAvailability
): RefObject<{availability: ControlAvailability; generation: number}> {
  const fenceRef = useRef({availability, generation: 0});
  useLayoutEffect(() => {
    if (fenceRef.current.availability !== availability) {
      fenceRef.current = {availability, generation: fenceRef.current.generation + 1};
    }
  }, [availability]);
  return fenceRef;
}

/**
 * Fences a native file dialog: `open` notes the availability's generation as the dialog opens, and
 * `checkPickIsCurrent` says whether its pick may be taken: the control is enabled, and was not disabled
 * while the dialog was open. A pick with no open noted, such as one made before hydration, needs only
 * the control to be enabled.
 * @sideEffect `checkPickIsCurrent` forgets the open it checked.
 */
export function useDialogFence(availability: ControlAvailability) {
  const fenceRef = useAvailabilityFence(availability);
  const openedRef = useRef<number | undefined>(undefined);
  return {
    open: (): void => {
      openedRef.current = fenceRef.current.generation;
    },
    checkPickIsCurrent: (): boolean => {
      const opened = openedRef.current;
      openedRef.current = undefined;
      const fence = fenceRef.current;
      return fence.availability === 'enabled' && (opened === undefined || opened === fence.generation);
    }
  };
}
