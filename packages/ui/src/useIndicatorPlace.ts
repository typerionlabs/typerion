import {useLayoutEffect, useRef} from 'react';
import type {RefObject} from 'react';

/**
 * Keeps native pre-hydration selection while enhancing its underline after hydration.
 * @sideEffect Measures tabs, writes indicator styles and observes native selection and resizing.
 */
export function useIndicatorPlace(
  barRef: RefObject<HTMLDivElement | null>,
  value: string | undefined,
  items: readonly unknown[]
): void {
  const placedFor = useRef<string | undefined>(undefined);
  const lastPlace = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const bar = barRef.current;
    const indicator = bar?.querySelector<HTMLElement>('[data-tab-indicator]');
    if (bar === null || indicator === null || indicator === undefined) {
      throw new Error('A tab bar lost its selection indicator.');
    }
    const place = (): void => {
      const selected = bar.querySelector<HTMLElement>('input:checked, a[aria-current="page"]');
      const face = selected?.closest<HTMLElement>('label, a');
      if (selected === null || face === null || face === undefined) {
        throw new Error('A tab bar has no selected tab.');
      }
      const selectedValue = selected.getAttribute('value') ?? selected.getAttribute('href')!;
      const {offsetLeft, offsetTop, offsetWidth, offsetHeight} = face;
      const nextPlace = `${selectedValue}:${offsetLeft}:${offsetTop}:${offsetWidth}:${offsetHeight}`;
      if (lastPlace.current === nextPlace) {
        return;
      }
      const isChange = placedFor.current !== undefined && placedFor.current !== selectedValue;
      indicator.toggleAttribute('data-slide', isChange);
      indicator.style.setProperty('--tab-left', `${offsetLeft}px`);
      indicator.style.setProperty('--tab-top', `${offsetTop}px`);
      indicator.style.setProperty('--tab-width', `${offsetWidth}px`);
      indicator.style.setProperty('--tab-height', `${offsetHeight}px`);
      bar.setAttribute('data-placed', '');
      placedFor.current = selectedValue;
      lastPlace.current = nextPlace;
    };
    place();
    const followNativeChange = (): void => {
      if (value === undefined) {
        place();
      }
    };
    bar.addEventListener('change', followNativeChange);
    const observer = new ResizeObserver(place);
    observer.observe(bar);
    for (const face of bar.querySelectorAll('label, a')) {
      observer.observe(face, {box: 'border-box'});
    }
    return () => {
      observer.disconnect();
      bar.removeEventListener('change', followNativeChange);
    };
  }, [barRef, value, items]);
}
