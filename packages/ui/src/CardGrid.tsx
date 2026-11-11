import type {ReactNode} from 'react';

import {cardGrid} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type CardGridProps = {
  /** Names the list when no heading beside it does. */
  label?: string;
  children: ReactNode;
};

/*
 * Components.
 */

/** A list of `Card`s, two a row at most, one a row when two wouldn't fit. */
export function CardGrid({label, children}: CardGridProps) {
  return (
    <ul className={cardGrid()} aria-label={label}>
      {children}
    </ul>
  );
}
