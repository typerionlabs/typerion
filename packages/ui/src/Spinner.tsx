import {useEffect, useState} from 'react';
import type {ReactNode} from 'react';
import {ProgressBar} from 'react-aria-components';

import {checkGlyph, loaderGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {spinner} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type PendingLabelProps = {
  status: 'pending' | 'complete' | 'settled';
  /** The action's natural icon, replaced in place by pending and complete indicators. */
  glyph?: Glyph;
  children: ReactNode;
};

/*
 * Constants.
 */

export const NAVIGATION_PENDING_DELAY_MS = 400;
export const NAVIGATION_PENDING_MINIMUM_MS = 400;

/*
 * Components.
 */

/** Decorative: the words beside it, or its control's name, say what is pending. */
export function Spinner() {
  return <Icon glyph={loaderGlyph} size="text" className={spinner().spinner} />;
}

/** A button's named progress stays centered without adding room beside its label. */
export function ButtonProgress() {
  return (
    <ProgressBar aria-label="Pending" isIndeterminate className={spinner().button} data-button-progress>
      <Spinner />
    </ProgressBar>
  );
}

/** A fixed, polite route fallback whose delay and minimum display time belong to the router. */
export function NavigationProgress() {
  const [isAnnounced, setIsAnnounced] = useState(false);
  useEffect(() => {
    // A live region needs an empty paint before its message.
    const frame = requestAnimationFrame(() => setIsAnnounced(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div
      role="status"
      aria-label="Loading…"
      aria-live="polite"
      aria-atomic="true"
      className={spinner().navigation}
    >
      {isAnnounced && <PendingLabel status="pending">Loading…</PendingLabel>}
    </div>
  );
}

/** Keeps status indicators in place, balancing iconless labels inside buttons. */
export function PendingLabel({status, glyph, children}: PendingLabelProps) {
  const classes = spinner();
  const indicator = status === 'complete' ? checkGlyph : glyph;
  return (
    <span className={classes.label} data-has-glyph={glyph !== undefined || undefined}>
      <span className={classes.indicator} aria-hidden="true">
        {status === 'pending' ? (
          <Spinner />
        ) : (
          indicator !== undefined && <Icon glyph={indicator} size="text" />
        )}
      </span>
      {children}
    </span>
  );
}
