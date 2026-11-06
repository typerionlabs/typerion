import type {ReactNode} from 'react';

import {loaderGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {spinner} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type PendingLabelProps = {
  isPending: boolean;
  /** `trailing` suits a button, which shows its progress after its words. */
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
