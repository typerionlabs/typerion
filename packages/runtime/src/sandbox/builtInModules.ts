/*
 * The built-in modules this runtime gives cells, each with exactly the values its declaration names, so
 * a cell that imports a name from the wrong module fails as it links, as the checker says it would.
 */

import {createCellFace} from '#/sandbox/cellFace.ts';
import {createControls} from '#/sandbox/controls.ts';
import type {ControlPlacer} from '#/sandbox/controls.ts';
import {createReactModule} from '#/sandbox/reactModule.ts';
import {computed, effect, signal, untrack} from '#/sandbox/signals.ts';
import {createSqlModule} from '#/sandbox/sql/sqlModule.ts';
import {createViewModule} from '#/sandbox/viewModule.ts';
import type {ViewModuleParts} from '#/sandbox/viewModule.ts';

/*
 * Constants.
 */

const NAMES_ONLY_PLACER: ControlPlacer = {
  claim: () => {
    throw new Error('These built-in modules give names only.');
  },
  add: () => undefined
};

const NAMES_ONLY_VIEW: ViewModuleParts = {
  binding: undefined,
  scope: {effect, addDisposer: () => undefined},
  onLegend: () => undefined,
  visible: signal(true),
  theme: signal('light'),
  reducedMotion: signal(false),
  face: createCellFace(),
  selectRows: () => {
    throw new Error('These built-in modules give names only.');
  }
};

/** Each built-in module's export names, by its specifier, read off the values themselves. */
export const BUILT_IN_EXPORTS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(createBuiltInModules(effect, NAMES_ONLY_PLACER, NAMES_ONLY_VIEW)).map(
    ([specifier, values]) => [specifier, Object.keys(values)]
  )
);

/*
 * Helpers.
 */

/** Each built-in module's values for one run of a cell, whose own `effect` stops with the run. */
export function createBuiltInModules(
  runEffect: typeof effect,
  placer: ControlPlacer,
  view: ViewModuleParts,
  finishSqlInputs?: () => void
): Readonly<Record<string, Readonly<Record<string, unknown>>>> {
  return {
    'typerion:signal': {signal, computed, effect: runEffect, untrack},
    'typerion:input': createControls(placer),
    'typerion:sql': createSqlModule(view.scope, finishSqlInputs),
    'typerion:view': createViewModule(view),
    'typerion:react': createReactModule(view)
  };
}
