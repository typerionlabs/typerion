import {computed} from '#/sandbox/signals.ts';
import type {Signal} from '#/sandbox/signals.ts';
import {createViewApi} from '#/sandbox/viewApi.ts';
import type {ViewBinding, ViewScope} from '#/sandbox/viewApi.ts';
import type {FrameTheme, LegendEntry} from '#/schemas/messages.ts';
import {INK_NAMES} from '#/theme.ts';

/*
 * Types.
 */

export type ViewModuleParts = {
  readonly binding: ViewBinding | undefined;
  readonly scope: ViewScope;
  readonly onLegend: (entries: readonly LegendEntry[]) => void;
  readonly visible: Signal<boolean>;
  readonly theme: Signal<FrameTheme>;
  readonly reducedMotion: Signal<boolean>;
};

/*
 * Constants.
 */

/** Declared now, but each throws until its display lands. */
const NOT_YET_NAMES = ['caption', 'readout', 'chart', 'svg', 'table'] as const;

const INKS = Object.freeze([...INK_NAMES]);

export function createViewModule(parts: ViewModuleParts): Readonly<Record<string, unknown>> {
  const api = createViewApi(parts.binding, parts.scope, parts.onLegend);
  const notYet = Object.fromEntries(
    NOT_YET_NAMES.map(name => [
      name,
      () => {
        throw new Error(`\`${name}\` from typerion:view isn't in this runtime yet.`);
      }
    ])
  );
  return {
    view: parts.binding?.element ?? createMissingView(),
    visible: readOnly(parts.visible),
    theme: readOnly(parts.theme),
    reducedMotion: readOnly(parts.reducedMotion),
    size: api.size,
    INKS,
    canvas: api.canvas,
    legend: api.legend,
    ...notYet
  };
}

/*
 * Helpers.
 */

/** What the page and the device say is theirs to set, so a cell reads it and never writes it. */
function readOnly<T>(source: Signal<T>): Signal<T> {
  return computed(() => source.get());
}

/** Makes any use of a missing view say what's missing. */
function createMissingView(): HTMLElement {
  const refuse = (): never => {
    throw new Error('`view` needs a view. Only a cell with a view shell has one.');
  };
  return new Proxy({} as HTMLElement, {get: refuse, set: refuse, has: refuse});
}
