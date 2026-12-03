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
  slots: ['spinner', 'label', 'indicator', 'button', 'buttonGlyph', 'navigation'],
  base: {
    spinner: {
      opacity: '0',
      animation: `${APPEAR}, ty-spin token(durations.spin) steps(8) infinite`,
      _motionReduce: {
        animation: `${APPEAR}, ty-breathe token(durations.pulse) ease-in-out token(durations.appearDelay) infinite`
      },
      ':is(button, [data-pending]:has(> select)) &': {
        opacity: 'visible',
        animation: 'ty-spin token(durations.spin) steps(8) infinite',
        _motionReduce: {animation: 'none'}
      }
    },
    label: {
      display: 'inline-flex',
      // Top alignment keeps the flex box from adding baseline space, so a line's height doesn't change.
      verticalAlign: 'top',
      alignItems: 'center',
      gap: 'spinner',
      color: 'text.muted',
      'button &': {
        color: 'inherit',
        '&:not([data-has-glyph])::after': {
          content: '""',
          width: '1em',
          flexShrink: '0'
        }
      }
    },
    indicator: {
      display: 'flex',
      alignItems: 'center',
      width: '1em',
      height: '1em',
      flexShrink: '0',
      order: '1',
      'button &': {order: '-1'}
    },
    navigation: {
      position: 'fixed',
      bottom: 'page',
      left: 'floating.mainCenter',
      transform: 'translateX(-50%)',
      width: 'fit-content',
      maxWidth: 'readableColumn',
      zIndex: 'statusBar.message',
      pointerEvents: 'none',
      '& svg': {
        opacity: '1',
        animation: 'ty-spin token(durations.spin) steps(8) infinite',
        _motionReduce: {animation: 'ty-breathe token(durations.pulse) ease-in-out infinite'}
      },
      '&:not(:empty)': {
        paddingBlock: 'control.block',
        paddingInline: 'control.inline',
        backgroundColor: 'surface',
        color: 'text',
        borderWidth: 'control',
        borderStyle: 'solid',
        borderColor: 'border',
        borderRadius: 'control',
        fontSize: 'control'
      }
    },
    buttonGlyph: {opacity: 'hidden', color: 'transparent'},
    button: {
      transformOrigin: 'center',
      pointerEvents: 'none'
    }
  }
});
