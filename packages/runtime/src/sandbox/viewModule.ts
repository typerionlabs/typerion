import type {CellFace} from '#/sandbox/cellFace.ts';
import {computeChartDisplay, computeSvgDisplay} from '#/sandbox/figures.ts';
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
  readonly face: CellFace;
};

/*
 * Constants.
 */

/** Declared now, but each throws until its display lands. */
const NOT_YET_NAMES = ['caption', 'readout', 'table'] as const;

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
    canvas: (draw: Parameters<typeof api.canvas>[0]) => {
      parts.face.claim('canvas', undefined);
      return api.canvas(draw);
    },
    legend: api.legend,
    chart: (spec: unknown, options?: unknown) => {
      checkIsChartSpec(spec, options);
      parts.face.claim('chart', computeChartDisplay(spec));
    },
    svg: (markup: unknown) => parts.face.claim('SVG', computeSvgDisplay(markup)),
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

/**
 * The chart forms this runtime draws: a Vega-Lite spec, with no pick.
 * @throws For an Observable Plot figure or a pick, which aren't in this runtime yet.
 */
function checkIsChartSpec(spec: unknown, options: unknown): void {
  // Known by its node type, since a figure made in a view's document is another realm's `Element`.
  if (typeof (spec as {readonly nodeType?: unknown} | undefined)?.nodeType === 'number') {
    throw new Error("`chart` of an Observable Plot figure isn't in this runtime yet.");
  }
  if (options !== undefined) {
    throw new Error("`chart` with a pick isn't in this runtime yet.");
  }
}

/** Makes any use of a missing view say what's missing. */
function createMissingView(): HTMLElement {
  const refuse = (): never => {
    throw new Error('`view` needs a view. Only a cell with a view shell has one.');
  };
  return new Proxy({} as HTMLElement, {get: refuse, set: refuse, has: refuse});
}
