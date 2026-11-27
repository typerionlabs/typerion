import {BrandMark} from '#/BrandMark.tsx';
import {wordmark} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type WordmarkProps = {
  size?: 'compact' | 'title' | 'notice';
};

/*
 * Constants.
 */

const MARK_SIZE = {compact: 22, title: 44, notice: 40} as const;

/*
 * Components.
 */

/** The brand lockup. Wrap it in a link when it leads somewhere. */
export function Wordmark({size = 'compact'}: WordmarkProps) {
  const classes = wordmark({size});
  return (
    <span className={classes.root} role="img" aria-label="Typerion">
      <BrandMark size={MARK_SIZE[size]} />
      <span className={classes.text}>Typerion</span>
    </span>
  );
}
