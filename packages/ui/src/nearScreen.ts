import {useEffect, useEffectEvent} from 'react';
import type {RefObject} from 'react';

/*
 * Constants.
 */

/** How far ahead of the screen a part loads, so it is ready when it arrives. */
const LOAD_AHEAD_MARGIN = '400px';

/*
 * Helpers.
 */

/**
 * Calls `onNear` once the element nears the screen, while `isWatching`. With `start: 'onReturn'` it
 * waits for the element to leave and come back first, so a load that just failed on screen isn't tried
 * again at once, over and over.
 * @sideEffect Observes the element's distance from the screen.
 */
export function useWhenNearScreen(
  ref: RefObject<HTMLElement | null>,
  isWatching: boolean,
  onNear: () => void,
  {start = 'now'}: {readonly start?: 'now' | 'onReturn'} = {}
): void {
  // An effect event, so a new callback each render never restarts the watch.
  const near = useEffectEvent(onNear);
  useEffect(() => {
    const element = ref.current;
    if (!isWatching || element === null) {
      return undefined;
    }
    const seen = {hasLeft: start === 'now'};
    const observer = new IntersectionObserver(
      entries => {
        const isNear = entries.some(entry => entry.isIntersecting);
        if (isNear && seen.hasLeft) {
          near();
        }
        seen.hasLeft ||= !isNear;
      },
      {rootMargin: LOAD_AHEAD_MARGIN}
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, isWatching, start]);
}
