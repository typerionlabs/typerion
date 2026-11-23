import type {CSSProperties, ReactNode} from 'react';

import {cx} from '#styled-system/css/index.js';
import {skeleton} from '#styled-system/recipes/index.js';
import {token} from '#styled-system/tokens/index.js';
import type {SizeToken} from '#styled-system/types/tokens.d.ts';

/*
 * Types.
 */

export type SkeletonProps = {
  shape?: 'line' | 'block' | 'row';
  /** A line inherits its parent's font and line height. */
  width?: SizeToken;
  fraction?: 'half' | 'twoThirds' | 'threeQuarters';
  height?: SizeToken;
  motion?: 'pulse' | 'none';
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
  const style = {
    '--skeleton-width': computeWidth(width, fraction),
    '--skeleton-height': height === undefined ? undefined : token.var(`sizes.${height}`)
  } as CSSProperties;
  return (
    <span aria-hidden="true" className={cx(skeleton({shape, motion}), className)} style={style}>
      {children}
    </span>
  );
}

/*
 * Helpers.
 */

function computeWidth(width: SizeToken | undefined, fraction: SkeletonProps['fraction']): string | undefined {
  if (fraction !== undefined) {
    return FRACTIONS[fraction];
  }
  return width === undefined ? undefined : token.var(`sizes.${width}`);
}
