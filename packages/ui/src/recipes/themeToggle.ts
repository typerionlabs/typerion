import {defineRecipe} from '@pandacss/dev';

/*
 * Constants.
 */

/** The light theme's face and name, then the dark theme's, in the order the toggle holds them. */
const LIGHT = '& > :is(:nth-child(1), :nth-child(3))';
const DARK = '& > :is(:nth-child(2), :nth-child(4))';
const HIDDEN = {display: 'none'} as const;

/*
 * Recipes.
 */

/**
 * A theme toggle's faces and names, of which it shows the pair for the theme the page shows, from the
 * pinned class or else the system's, so it is right in the first paint, before any script runs.
 */
export const themeToggleRecipe = defineRecipe({
  className: 'themeToggle',
  base: {
    [DARK]: HIDDEN,
    '.dark &': {[LIGHT]: HIDDEN, [DARK]: {display: 'revert'}},
    '@media (prefers-color-scheme: dark)': {
      ':root:not(.light) &': {[LIGHT]: HIDDEN, [DARK]: {display: 'revert'}}
    }
  }
});
