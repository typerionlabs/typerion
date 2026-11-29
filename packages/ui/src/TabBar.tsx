import {useId, useLayoutEffect, useRef} from 'react';
import type {ReactNode, RefObject} from 'react';

import {MAX_TABS} from '#/theme/tabs.ts';
import {tabBar} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type Tab<Value extends string> = {
  readonly value: Value;
  readonly label: string;
  readonly panel: ReactNode;
  /** Problems found in the panel, shown beside the label. Zero shows nothing. */
  readonly problemCount?: number;
};

export type TabBarProps<Value extends string> = {
  label: string;
  tabs: readonly Tab<Value>[];
  defaultValue: Value;
  value?: Value;
  onChange?: (value: Value) => void;
};

/*
 * Constants.
 */

/** Review choice: both tints fill the slot, with the button radius or square corners. */
const TINT_SHAPE = 'rounded';

/*
 * Components.
 */

/**
 * A row of tabs over the panels they switch. Each tab is a native radio, and CSS reveals the panel of
 * the checked one, so switching works from the server's markup, before the page's code loads, and every
 * panel stays mounted, keeping its state.
 */
export function TabBar<Value extends string>({
  label,
  tabs,
  defaultValue,
  value,
  onChange
}: TabBarProps<Value>) {
  const groupName = useId();
  const barRef = useRef<HTMLDivElement>(null);
  useIndicatorPlace(barRef, value, tabs);
  if (tabs.length > MAX_TABS) {
    throw new Error(`The tabs "${label}" have ${tabs.length} tabs, past the ${MAX_TABS} a bar shows.`);
  }
  if (!tabs.some(tab => tab.value === (value ?? defaultValue))) {
    throw new Error(`"${value ?? defaultValue}" is none of the tabs of "${label}".`);
  }
  const classes = tabBar();
  return (
    <div className={classes.root} data-tab-tint-shape={TINT_SHAPE}>
      <div ref={barRef} className={classes.bar} role="radiogroup" aria-label={label}>
        {tabs.map((tab, index) => (
          <label
            className={classes.tab}
            key={tab.value}
            onPointerEnter={event => {
              if (event.pointerType !== 'touch') {
                event.currentTarget.setAttribute('data-hovered', '');
              }
            }}
            onPointerLeave={event => event.currentTarget.removeAttribute('data-hovered')}
          >
            <input
              className={classes.input}
              type="radio"
              name={groupName}
              value={tab.value}
              defaultChecked={value === undefined ? tab.value === defaultValue : undefined}
              checked={value === undefined ? undefined : tab.value === value}
              onChange={() => onChange?.(tab.value)}
            />
            <span id={computeNameId(groupName, index)}>{tab.label}</span>
            <ProblemBadge count={tab.problemCount ?? 0} />
          </label>
        ))}
        <span className={classes.indicator} aria-hidden="true" data-tab-indicator="" />
      </div>
      {/* Each panel is named by its tab, so a screen reader moving on from the tabs hears whose it is. */}
      {tabs.map((tab, index) => (
        <div
          className={classes.panel}
          key={tab.value}
          role="group"
          aria-labelledby={computeNameId(groupName, index)}
        >
          {tab.panel}
        </div>
      ))}
    </div>
  );
}

/** A count drawn as a badge, which a screen reader hears in words, as part of its tab's name. */
function ProblemBadge({count}: {count: number}) {
  if (count === 0) {
    return undefined;
  }
  const words = count === 1 ? '1 problem' : `${count} problems`;
  const classes = tabBar();
  return (
    <>
      <span className={classes.badge} aria-hidden="true">
        {count}
      </span>
      <span className={classes.problems}>{` ${words}`}</span>
    </>
  );
}

/*
 * Hooks.
 */

/**
 * Keeps native pre-hydration selection while enhancing its underline after hydration.
 * @sideEffect Measures tabs, writes indicator styles and observes native selection and resizing.
 */
function useIndicatorPlace(
  barRef: RefObject<HTMLDivElement | null>,
  value: string | undefined,
  tabs: readonly Tab<string>[]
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
}

/*
 * Helpers.
 */

function computeNameId(groupName: string, index: number): string {
  return `${groupName}-${index}-name`;
}
