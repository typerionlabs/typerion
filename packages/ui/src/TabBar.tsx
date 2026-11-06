import {useId} from 'react';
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
};

/*
 * Components.
 */

/**
 * A row of tabs over the panels they switch. Each tab is a native radio, and CSS reveals the panel of
 * the checked one, so switching works from the server's markup, before the page's code loads, and every
 * panel stays mounted, keeping its state.
 */
export function TabBar<Value extends string>({label, tabs, defaultValue}: TabBarProps<Value>) {
  const groupName = useId();
  if (tabs.length > MAX_TABS) {
    throw new Error(`The tabs "${label}" have ${tabs.length} tabs, past the ${MAX_TABS} a bar shows.`);
  }
  if (!tabs.some(tab => tab.value === defaultValue)) {
    throw new Error(`"${defaultValue}" is none of the tabs of "${label}".`);
  }
  const classes = tabBar();
  return (
    <div className={classes.root}>
      <div className={classes.bar} role="radiogroup" aria-label={label}>
        {tabs.map((tab, index) => (
          <label className={classes.tab} key={tab.value}>
            <input
              className={classes.input}
              type="radio"
              name={groupName}
              value={tab.value}
              defaultChecked={tab.value === defaultValue}
            />
            <span id={computeNameId(groupName, index)}>{tab.label}</span>
            <ProblemBadge count={tab.problemCount ?? 0} />
          </label>
        ))}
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
 * Helpers.
 */

function computeNameId(groupName: string, index: number): string {
  return `${groupName}-${index}-name`;
}
