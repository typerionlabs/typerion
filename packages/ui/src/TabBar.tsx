import {lazy, Suspense, useEffect, useId, useRef, useState} from 'react';
import type {ReactNode} from 'react';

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

const TabBarEnhancement = lazy(() =>
  import('#/TabBarEnhancement.tsx').then(module => ({default: module.TabBarEnhancement}))
);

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
  const isAfterPaint = useIsAfterPaint();
  if (tabs.length > MAX_TABS) {
    throw new Error(`The tabs "${label}" have ${tabs.length} tabs, past the ${MAX_TABS} a bar shows.`);
  }
  if (!tabs.some(tab => tab.value === (value ?? defaultValue))) {
    throw new Error(`"${value ?? defaultValue}" is none of the tabs of "${label}".`);
  }
  const classes = tabBar();
  return (
    <div className={classes.root}>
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
        {isAfterPaint && (
          <Suspense fallback={undefined}>
            <TabBarEnhancement barRef={barRef} value={value} tabs={tabs} />
          </Suspense>
        )}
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

/** @sideEffect Waits for a native selection-border paint before loading the sliding indicator. */
function useIsAfterPaint(): boolean {
  const [isAfterPaint, setIsAfterPaint] = useState(false);
  useEffect(() => {
    const frames = {afterPaint: 0};
    const paint = requestAnimationFrame(() => {
      frames.afterPaint = requestAnimationFrame(() => setIsAfterPaint(true));
    });
    return () => {
      cancelAnimationFrame(paint);
      cancelAnimationFrame(frames.afterPaint);
    };
  }, []);
  return isAfterPaint;
}

/*
 * Helpers.
 */

function computeNameId(groupName: string, index: number): string {
  return `${groupName}-${index}-name`;
}
