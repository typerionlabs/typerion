import {useLayoutEffect, useRef} from 'react';
import type {RefObject} from 'react';

import type {Tab} from '#/TabBar.tsx';

/**
 * Replaces the native selection border without animating its first measurement.
 * @sideEffect Measures tabs and observes native selection and resizing.
 */
export function TabBarEnhancement({
  barRef,
  value,
  tabs
}: {
  barRef: RefObject<HTMLDivElement | null>;
  value: string | undefined;
  tabs: readonly Tab<string>[];
}) {
  const placedFor = useRef<string | undefined>(undefined);
  const lastPlace = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const bar = barRef.current;
    const indicator = bar?.querySelector<HTMLElement>('[data-tab-indicator]');
    if (bar === null || indicator === null || indicator === undefined) {
      throw new Error('A tab bar lost its selection indicator.');
    }
    const place = (): void => {
      const selected = bar.querySelector<HTMLInputElement>('input:checked');
      const face = selected?.closest('label');
      if (selected === null || face === null || face === undefined) {
        throw new Error('A tab bar has no selected tab.');
      }
      const {offsetLeft, offsetTop, offsetWidth, offsetHeight} = face;
      const nextPlace = `${selected.value}:${offsetLeft}:${offsetTop}:${offsetWidth}:${offsetHeight}`;
      if (lastPlace.current === nextPlace) {
        return;
      }
      const isChange = placedFor.current !== undefined && placedFor.current !== selected.value;
      indicator.toggleAttribute('data-slide', isChange);
      indicator.style.setProperty('--tab-left', `${offsetLeft}px`);
      indicator.style.setProperty('--tab-top', `${offsetTop}px`);
      indicator.style.setProperty('--tab-width', `${offsetWidth}px`);
      indicator.style.setProperty('--tab-height', `${offsetHeight}px`);
      bar.setAttribute('data-placed', '');
      placedFor.current = selected.value;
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
    for (const face of bar.querySelectorAll('label')) {
      observer.observe(face, {box: 'border-box'});
    }
    return () => {
      observer.disconnect();
      bar.removeEventListener('change', followNativeChange);
    };
  }, [barRef, value, tabs]);
  return undefined;
}
