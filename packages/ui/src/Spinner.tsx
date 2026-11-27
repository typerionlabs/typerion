import type {ReactNode} from 'react';
import {ProgressBar} from 'react-aria-components';

import {loaderGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {spinner} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type PendingLabelProps = {
  isPending: boolean;
  /** Which side of the status text holds the spinner. */
  placement: 'leading' | 'trailing';
  children: ReactNode;
};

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

/** Announces a route change over the current page without moving its content. */
export function NavigationProgress({isPending}: {isPending: boolean}) {
  return (
    <div role="status" className={spinner().navigation}>
      {isPending && (
        <PendingLabel isPending placement="leading">
          Opening page…
        </PendingLabel>
      )}
    </div>
  );
}

export function PendingLabel({isPending, placement, children}: PendingLabelProps) {
  if (!isPending) {
    return children;
  }
  return (
    <span className={spinner().label}>
      {placement === 'leading' && <Spinner />}
      {children}
      {placement === 'trailing' && <Spinner />}
    </span>
  );
}
