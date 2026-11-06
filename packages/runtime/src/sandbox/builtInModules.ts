/*
 * The built-in modules this runtime gives cells, each with exactly the values its declaration names, so
 * a cell that imports a name from the wrong module fails as it links, as the checker says it would.
 */

import {CONTROLS} from '#/sandbox/controls.ts';
import {computed, effect, signal, untrack} from '#/sandbox/signals.ts';

/*
 * Constants.
 */

/** Each built-in module's export names, by its specifier, read off the values themselves. */
export const BUILT_IN_EXPORTS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(createBuiltInModules(effect)).map(([specifier, values]) => [specifier, Object.keys(values)])
);

/*
 * Helpers.
 */

/** Each built-in module's values for one run of a cell, whose own `effect` stops with the run. */
export function createBuiltInModules(
  runEffect: typeof effect
): Readonly<Record<string, Readonly<Record<string, unknown>>>> {
  return {
    'typerion:signal': {signal, computed, effect: runEffect, untrack},
    'typerion:input': CONTROLS
  };
}
