import {useLayoutEffect, useRef} from 'react';
import type {RefObject} from 'react';

/**
 * Animates selection changes between the underlines already painted by CSS.
 * @sideEffect Measures selection changes, animates underlines and observes native radio changes.
 */
export function useIndicatorPlace(
  barRef: RefObject<HTMLDivElement | null>,
  value: string | undefined,
  items: readonly unknown[]
): void {
  const previous = useRef<HTMLElement | undefined>(undefined);
  const motion = useRef<Animation | undefined>(undefined);
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (bar === null) {
      throw new Error('A tab bar lost its selection indicator.');
    }
    const place = (): void => {
      const indicator = bar.querySelector<HTMLElement>(
        ':is(label:has(input:checked), a[aria-current="page"]) > [data-tab-indicator]'
      );
      if (indicator === null) {
        throw new Error('A tab bar has no selected tab.');
      }
      const prior = previous.current;
      if (prior === indicator) {
        return;
      }
      previous.current = indicator;
      bar.setAttribute('data-placed', '');
      if (prior === undefined || !prior.isConnected) {
        return;
      }
      // Read the interrupted position before cancelling, so rapid changes continue from the visible ink.
      const before = prior.getBoundingClientRect();
      motion.current?.cancel();
      const after = indicator.getBoundingClientRect();
      const style = getComputedStyle(indicator);
      if (style.transitionProperty === 'none' || before.width === 0 || after.width === 0) {
        return;
      }
      const zoom = after.width / Number.parseFloat(style.width);
      motion.current = indicator.animate(
        [
          {
            transform: `translate(${(before.left - after.left) / zoom}px, ${(before.bottom - after.bottom) / zoom}px) scaleX(${before.width / after.width})`
          },
          // Match transform functions: WebKit can roll back the last frame of a `none` endpoint.
          {transform: 'translate(0px, 0px) scaleX(1)'}
        ],
        {
          duration: Number.parseFloat(style.transitionDuration) * 1000,
          easing: style.transitionTimingFunction
        }
      );
    };
    place();
    const followNativeChange = (): void => {
      if (value === undefined) {
        place();
      }
    };
    bar.addEventListener('change', followNativeChange);
    return () => {
      bar.removeEventListener('change', followNativeChange);
    };
  }, [barRef, value, items]);
  useLayoutEffect(
    () => () => {
      motion.current?.cancel();
    },
    []
  );
}
