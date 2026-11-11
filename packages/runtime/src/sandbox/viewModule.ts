import type {CellFace} from '#/sandbox/cellFace.ts';
import {readChartPickOptions} from '#/sandbox/chartSelection.ts';
import type {ChartPickBinding, ChartPickOptions} from '#/sandbox/chartSelection.ts';
import {computeChartDisplay, computeSvgDisplay} from '#/sandbox/figures.ts';
import {computed} from '#/sandbox/signals.ts';
import type {Signal} from '#/sandbox/signals.ts';
import {computeTableData, computeTableDisplay} from '#/sandbox/tables.ts';
import type {TableRow} from '#/sandbox/tables.ts';
import {readTableSelection} from '#/sandbox/tableSelection.ts';
import type {TableSelectBinding} from '#/sandbox/tableSelection.ts';
import {createViewApi} from '#/sandbox/viewApi.ts';
import type {ViewBinding, ViewScope} from '#/sandbox/viewApi.ts';
import type {FigureValue} from '#/schemas/displays.ts';
import type {FrameTheme, LegendEntry} from '#/schemas/messages.ts';
import type {TableData, TableSelection} from '#/schemas/tables.ts';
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
  readonly selectChart: (
    display: Extract<FigureValue, {readonly kind: 'vega-lite'}>,
    options: ChartPickOptions,
    source: Readonly<Record<string, unknown>>
  ) => ChartPickBinding;
  /** Binds a selecting table to the reader's picks for this cell. */
  readonly selectRows: (
    data: TableData,
    rows: readonly TableRow[],
    selection: TableSelection
  ) => TableSelectBinding;
};

/*
 * Constants.
 */

/** Declared now, but each throws until its display lands. */
const NOT_YET_NAMES = ['caption', 'readout'] as const;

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
      checkIsChartSpec(spec);
      let selection: ReturnType<typeof readChartPickOptions> | undefined;
      if (options !== undefined) {
        selection = readChartPickOptions(options);
      }
      const display = computeChartDisplay(spec);
      parts.face.claim('chart', display);
      if (selection === undefined) {
        return undefined;
      }
      const binding = parts.selectChart(display, selection, spec as Readonly<Record<string, unknown>>);
      display.pick = binding.displayPick;
      parts.scope.addDisposer(binding.dispose);
      return binding.value;
    },
    svg: (markup: unknown) => parts.face.claim('SVG', computeSvgDisplay(markup)),
    table: (rows: unknown, options?: unknown) => {
      const {data, rows: checked} = computeTableData(rows);
      if (options === undefined) {
        parts.face.claim('table', computeTableDisplay(data, undefined), data);
        return undefined;
      }
      const selection = readTableSelection(options, data);
      // The face first, so a second face binds no picks.
      parts.face.claim('table', computeTableDisplay(data, selection), data);
      const binding = parts.selectRows(data, checked, selection);
      parts.scope.addDisposer(binding.dispose);
      return binding.value;
    },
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
 * @throws For an Observable Plot figure, which this runtime does not draw yet.
 */
function checkIsChartSpec(spec: unknown): void {
  // Known by its node type, since a figure made in a view's document is another realm's `Element`.
  if (typeof (spec as {readonly nodeType?: unknown} | undefined)?.nodeType === 'number') {
    throw new Error("`chart` of an Observable Plot figure isn't in this runtime yet.");
  }
}

/** Makes any use of a missing view say what's missing. */
function createMissingView(): HTMLElement {
  const refuse = (): never => {
    throw new Error('`view` needs a view. Only a cell with a view shell has one.');
  };
  return new Proxy({} as HTMLElement, {get: refuse, set: refuse, has: refuse});
}
