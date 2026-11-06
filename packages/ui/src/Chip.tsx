import type {ReactNode} from 'react';

import {chip} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type ChipProps = {children: ReactNode};

/*
 * Components.
 */

/** A word or two beside a name, such as a column's type or a cell's language. */
export function Chip({children}: ChipProps) {
  return <span className={chip()}>{children}</span>;
}
