import type {CSSProperties, ReactNode} from 'react';

import {cx} from '#styled-system/css/index.js';
import {skeleton} from '#styled-system/recipes/index.js';
import type {SkeletonVariantProps} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type SkeletonProps = SkeletonVariantProps & {
  /** A line inherits its parent's font and line height. */
  fraction?: 'half' | 'twoThirds' | 'threeQuarters';
  className?: string;
  children?: ReactNode;
};

/*
 * Constants.
 */

const FRACTIONS = {half: '50%', twoThirds: '66.666667%', threeQuarters: '75%'} as const;

/*
 * Components.
 */

/** Hidden from assistive technology. Mark the owning content region `aria-busy` while it loads. */
export function Skeleton({shape, width, fraction, height, motion, className, children}: SkeletonProps) {
  const style =
    fraction === undefined ? undefined : ({'--skeleton-width': FRACTIONS[fraction]} as CSSProperties);
  return (
    <span
      aria-hidden="true"
      inert
      className={cx(
        skeleton({shape, width: fraction === undefined ? width : undefined, height, motion}),
        className
      )}
      style={style}
    >
      {children}
    </span>
  );
}
