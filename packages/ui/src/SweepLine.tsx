import {useEffect, useState} from 'react';

import {cx} from '#styled-system/css/index.js';
import {sweepLine} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

/**
 * How long work runs before its sweep shows. An ordinary rerun as a slider moves takes tens of
 * milliseconds, so a drag shows nothing, and a wait a reader notices shows the sweep.
 */
export const SWEEP_DELAY_MS = 300;

/*
 * Components.
 */

/**
 * A thin highlight that sweeps a line already on the page while slow work runs. Decorative: the work's
 * own words, such as an output's description, say what is happening.
 */
export function SweepLine({isRunning, className}: {isRunning: boolean; className?: string}) {
  const isSlow = useIsSlow(isRunning);
  return (
    <span
      className={cx(sweepLine(), className)}
      data-active={isRunning && isSlow ? '' : undefined}
      aria-hidden="true"
      data-sweep-line
    />
  );
}

/*
 * Hooks.
 */

/**
 * Whether the work running now has outlasted the sweep's delay. Each run waits its own delay.
 * @sideEffect Holds a timer while work runs.
 */
function useIsSlow(isRunning: boolean): boolean {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    if (!isRunning) {
      return undefined;
    }
    const timer = setTimeout(() => setIsSlow(true), SWEEP_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setIsSlow(false);
    };
  }, [isRunning]);
  return isSlow;
}
