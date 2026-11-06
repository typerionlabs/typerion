import {defineSlotRecipe} from '@pandacss/dev';

/*
 * Constants.
 */

/** Work that finishes sooner than the appear delay never shows a spinner, so fast runs don't flicker. */
const APPEAR = 'ty-appear token(durations.0) linear token(durations.appearDelay) forwards';

/*
 * Recipes.
 */

/**
 * The loader icon, turning in the text's color once work outlasts a moment. Under reduced motion it
 * breathes slowly instead of turning.
 */
export const spinnerRecipe = defineSlotRecipe({
  className: 'spinner',
  slots: ['spinner', 'label'],
  base: {
    spinner: {
      opacity: '0',
      animation: `${APPEAR}, ty-spin token(durations.spin) steps(8) infinite`,
      _motionReduce: {
        animation: `${APPEAR}, ty-breathe token(durations.pulse) ease-in-out token(durations.appearDelay) infinite`
      },
      // A label stacked out of sight, as a button's Loading… waits under its label, keeps its spinner's
      // place but stills it, so a page of hundreds of cells doesn't turn hundreds of hidden spinners.
      '[data-visible="false"] &': {animation: 'none'}
    },
    label: {
      display: 'inline-flex',
      // Top alignment keeps the flex box from adding baseline space, so a line's height doesn't change.
      verticalAlign: 'top',
      alignItems: 'center',
      gap: 'spinner'
    }
  }
});
