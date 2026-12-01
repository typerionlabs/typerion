import {defineRecipe} from '@pandacss/dev';

/*
 * Types.
 */

type SweepStrength = 'faint' | 'moderate' | 'present';

/*
 * Constants.
 */

/** How present the sweep is: `faint` is barely there, `moderate` quiet, and `present` a little more. */
const SWEEP_STRENGTH: SweepStrength = 'moderate';

/** Shows nothing until work outlasts the delay, so a quick update never flashes. */
const APPEAR = 'ty-appear token(durations.0) linear token(durations.sweep.delay) forwards';

/*
 * Recipes.
 */

/**
 * A highlight that sweeps along a line while slow work runs, laid over a divider that is already there,
 * so it takes no room. It runs while `data-active` is set. Under reduced motion the line takes the
 * highlight's tint instead, and nothing moves.
 */
export const sweepLineRecipe = defineRecipe({
  className: 'sweep-line',
  base: {
    position: 'absolute',
    insetInline: '0',
    height: `sweep.${SWEEP_STRENGTH}`,
    overflow: 'hidden',
    opacity: 'hidden',
    pointerEvents: 'none',
    _after: {
      content: '""',
      position: 'absolute',
      insetBlock: '0',
      insetInlineStart: '0',
      width: 'sweep.segment',
      background: `linear-gradient(to right, transparent, token(colors.sweep.${SWEEP_STRENGTH}), transparent)`,
      transform: 'translateX(-100%)'
    },
    '&[data-active]': {
      animation: APPEAR,
      _after: {
        animation: 'ty-sweep token(durations.sweep.pass) ease-in-out token(durations.sweep.delay) infinite'
      },
      _motionReduce: {
        backgroundColor: `sweep.${SWEEP_STRENGTH}`,
        _after: {animation: 'none'}
      }
    }
  }
});
