import * as v from 'valibot';

import {checkIsSamePick, clampPick, computePickChannels} from '#/lib/chartPick.ts';
import type {ControlPlacer} from '#/sandbox/controls.ts';
import {checkHoldsRows, readSpecRows} from '#/sandbox/display/specRows.ts';
import {computeVegaAxes, readKnownVegaAxes} from '#/sandbox/display/vegaAxes.ts';
import {parseSpec} from '#/sandbox/display/vegaDisplay.ts';
import {readVegaEncoding} from '#/sandbox/display/vegaEncoding.ts';
import {revivePickData} from '#/sandbox/pickValue.ts';
import type {PickData} from '#/sandbox/pickValue.ts';
import {computed, signal, untrack} from '#/sandbox/signals.ts';
import type {Signal} from '#/sandbox/signals.ts';
import {attachTableColumns, describeTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';
import {chartPickAxesSchema, chartPickValueSchema} from '#/schemas/chartPicks.ts';
import type {ChartPickAxis, ChartPickPart, DisplayPick} from '#/schemas/chartPicks.ts';
import {checkIsControlValue} from '#/schemas/controls.ts';
import type {ControlDescriptor, ControlValue} from '#/schemas/controls.ts';
import {MAX_CONTROL_LABEL_LENGTH} from '#/schemas/limits.ts';

/*
 * Types.
 */

type ChartSpec = Readonly<Record<string, unknown>>;
type PointRows = {
  readonly rows: readonly Readonly<Record<string, unknown>>[];
  readonly xField: string | undefined;
  readonly readX: Extract<ChartPickSource, {readonly kind: 'read'}>['readPointX'];
};

/**
 * What a pick reads its axes and rows from: a Vega-Lite spec, whose axes Vega finds, or a figure the
 * runtime already read, as an Observable Plot figure's scales and marks.
 */
export type ChartPickSource =
  | {readonly kind: 'spec'; readonly spec: Readonly<Record<string, unknown>>; readonly specJson: string}
  | {
      readonly kind: 'read';
      readonly axes: readonly ChartPickAxis[] | undefined;
      readonly rows: readonly Readonly<Record<string, unknown>>[];
      readonly readPointX?: (row: Readonly<Record<string, unknown>>, index: number) => unknown;
    };

export type ChartPickBinding = {
  readonly value: Signal<unknown>;
  readonly displayPick: DisplayPick;
  readonly ready: Promise<void>;
  readonly dispose: () => void;
};

/*
 * Schemas.
 */

const optionsSchema = v.strictObject({
  pick: v.picklist(['x', 'y', 'xy', 'color', 'point', 'points']),
  label: v.optional(v.pipe(v.string(), v.maxLength(MAX_CONTROL_LABEL_LENGTH)))
});

/*
 * Inferred types.
 */

export type ChartPickOptions = v.InferOutput<typeof optionsSchema>;

/** @sideEffect Registers the chart as a retained control and starts its scale discovery. */
export function createChartPick({
  placer,
  bindingId,
  source,
  options,
  readIsCurrent
}: {
  readonly placer: ControlPlacer;
  readonly bindingId: string;
  readonly source: ChartPickSource;
  readonly options: ChartPickOptions;
  readonly readIsCurrent: () => boolean;
}): ChartPickBinding {
  const isPoint = options.pick === 'point' || options.pick === 'points';
  if (isPoint && source.kind === 'spec' && !checkHoldsRows(source.spec)) {
    throw new TypeError(
      `pick '${options.pick}' reads the marks' rows from the spec's data.values, which this spec doesn't hold.`
    );
  }
  const channels = computePickChannels(options.pick);
  const mode = options.pick === 'xy' ? 'xy' : 'axis';
  const rows = readSourceRows();
  const pointRows: PointRows = {
    rows,
    xField: readPointXField(),
    readX: source.kind === 'read' ? source.readPointX : undefined
  };
  const {id, starts} = placer.claim('chartPick', options.label);
  const known = readPointAxes(options) ?? readKnownAxes();
  const axes = signal<readonly ChartPickAxis[] | undefined>(readNamedAxes());
  const state = {isDisposed: false};
  const controller = new AbortController();
  const checkIsCurrent = (): boolean => !state.isDisposed && readIsCurrent();
  const readStart = (candidates: readonly ControlValue[]): readonly ChartPickPart[] => {
    for (const candidate of candidates) {
      if (v.is(chartPickValueSchema, candidate)) {
        return fitParts(axes.get(), candidate.pick, rows.length);
      }
    }
    return channels.map(() => ({kind: 'all'}));
  };
  const parts = signal(
    untrack(() => readStart(starts)),
    {equals: checkIsSamePick}
  );
  const displayPick = {
    controlId: id,
    bindingId,
    channels,
    axes: untrack(() => axes.get()) ?? []
  };
  const value = computed(() => computePickValue(axes.get(), parts.get(), mode, pointRows));
  const readWire = (): v.InferOutput<typeof chartPickValueSchema> => ({bindingId, pick: parts.get()});
  const describe = (label: string | undefined): Extract<ControlDescriptor, {kind: 'chartPick'}> => {
    const descriptor: Extract<ControlDescriptor, {kind: 'chartPick'}> = {
      kind: 'chartPick',
      id,
      label,
      bindingId,
      axes: untrack(() => axes.get()) ?? [],
      value: untrack(() => parts.get())
    };
    if (isPoint) {
      return {...descriptor, rowCount: rows.length};
    }
    return descriptor;
  };
  placer.add({
    kind: 'chartPick',
    id,
    label: options.label,
    handle: value,
    describe,
    keep: () => untrack(readWire),
    watch: readWire,
    apply: wire => {
      if (
        !checkIsCurrent() ||
        !v.is(chartPickValueSchema, wire) ||
        !checkIsControlValue(describe(options.label), wire)
      ) {
        return false;
      }
      parts.set(
        fitParts(
          untrack(() => axes.get()),
          wire.pick,
          rows.length
        )
      );
      return true;
    },
    restart: candidates => {
      if (checkIsCurrent()) {
        parts.set(untrack(() => readStart(candidates)));
      }
    },
    tick: undefined
  });
  const ready = discoverAxes();
  // The cell can keep running before its completion boundary awaits discovery.
  void ready.catch(() => undefined);
  return {
    value,
    displayPick,
    ready,
    dispose: () => {
      state.isDisposed = true;
      controller.abort(new Error('The chart run ended before its axes were ready.'));
    }
  };

  function readSourceRows(): readonly Readonly<Record<string, unknown>>[] {
    if (!isPoint) {
      return [];
    }
    if (source.kind === 'read') {
      return source.rows;
    }
    return captureSourceRows(source.spec) ?? [];
  }

  function readPointXField(): string | undefined {
    if (isPoint && source.kind === 'spec') {
      return readXField(parseSpec(source.specJson));
    }
    return undefined;
  }

  function readKnownAxes(): readonly ChartPickAxis[] | undefined {
    if (source.kind === 'read') {
      return source.axes;
    }
    return readKnownVegaAxes(source.specJson, channels);
  }

  function readNamedAxes(): readonly ChartPickAxis[] | undefined {
    if (known !== undefined) {
      return nameAxes(known, options.label);
    }
    return undefined;
  }

  async function discoverAxes(): Promise<void> {
    if (
      options.pick === 'point' ||
      options.pick === 'points' ||
      source.kind === 'read' ||
      untrack(() => axes.get()) !== undefined
    ) {
      return;
    }
    const discovered = await computeVegaAxes(
      source.specJson,
      computePickChannels(options.pick),
      controller.signal
    );
    if (!checkIsCurrent()) {
      return;
    }
    const named = nameAxes(discovered, options.label);
    displayPick.axes = named;
    axes.set(named);
    parts.set(
      fitParts(
        named,
        untrack(() => parts.get()),
        rows.length
      )
    );
  }
}

/*
 * Helpers.
 */

/** The authored options, refused before a chart installs a retained control. */
export function readChartPickOptions(options: unknown): ChartPickOptions {
  const parsed = v.safeParse(optionsSchema, options);
  if (!parsed.success) {
    throw new TypeError(
      "chart's options take pick: 'x', 'y', 'xy', 'color', 'point' or 'points', and an optional label."
    );
  }
  return parsed.output;
}

function readPointAxes(options: ChartPickOptions): readonly ChartPickAxis[] | undefined {
  if (options.pick === 'point') {
    return [{kind: 'point', channel: 'point', title: options.label ?? 'Point'}];
  }
  if (options.pick === 'points') {
    return [{kind: 'points', channel: 'points', title: options.label ?? 'Points'}];
  }
  return undefined;
}

function nameAxes(axes: readonly ChartPickAxis[], label: string | undefined): readonly ChartPickAxis[] {
  const first = axes[0];
  const named = [...axes];
  if (label !== undefined && axes.length === 1 && first !== undefined) {
    named[0] = {...first, title: label};
  }
  const parsed = v.safeParse(chartPickAxesSchema, named);
  if (!parsed.success) {
    throw new RangeError(parsed.issues[0].message);
  }
  return parsed.output;
}

function fitParts(
  axes: readonly ChartPickAxis[] | undefined,
  parts: readonly ChartPickPart[],
  rowCount: number
): readonly ChartPickPart[] {
  const fitted = fitToAxes();
  return fitted.map(part => {
    if (part.kind === 'point') {
      if (part.point.series === 0 && part.point.index < rowCount) {
        return part;
      }
      return {kind: 'all'};
    }
    if (part.kind === 'points') {
      const points = part.points.filter(point => point.series === 0 && point.index < rowCount);
      return {kind: 'points', points};
    }
    return part;
  });

  function fitToAxes(): readonly ChartPickPart[] {
    if (axes === undefined) {
      return parts;
    }
    return clampPick(axes, parts);
  }
}

function computePickValue(
  axes: readonly ChartPickAxis[] | undefined,
  parts: readonly ChartPickPart[],
  mode: 'axis' | 'xy',
  source: PointRows
): unknown {
  const axis = axes?.[0];
  if (axis?.kind === 'point') {
    return computePointValue(parts[0], source);
  }
  if (axis?.kind === 'points') {
    return computePointsValue(parts[0], source.rows);
  }
  return computeAxisValue(axes, parts, mode);
}

function computePointValue(part: ChartPickPart | undefined, source: PointRows): unknown {
  const row = readPickedRow(part, source.rows);
  const x = readPickedX(row, source, part);
  return revivePickData({kind: 'point', isPicked: row !== undefined, row, x});
}

function readPickedRow(
  part: ChartPickPart | undefined,
  rows: readonly Readonly<Record<string, unknown>>[]
): Readonly<Record<string, unknown>> | undefined {
  if (part?.kind !== 'point' || part.point.series !== 0) {
    return undefined;
  }
  return rows[part.point.index];
}

function readPickedX(
  row: Readonly<Record<string, unknown>> | undefined,
  source: PointRows,
  part: ChartPickPart | undefined
): unknown {
  if (row === undefined) {
    return undefined;
  }
  if (source.readX !== undefined && part?.kind === 'point') {
    return source.readX(row, part.point.index);
  }
  return source.xField === undefined ? undefined : row[source.xField];
}

function computePointsValue(
  part: ChartPickPart | undefined,
  sourceRows: readonly Readonly<Record<string, unknown>>[]
): unknown {
  const selected = new Set<number>();
  if (part?.kind === 'points') {
    for (const point of part.points) {
      if (point.series === 0) {
        selected.add(point.index);
      }
    }
  }
  const rows = sourceRows.filter((_row, index) => selected.has(index));
  const columns = readSelectedColumns(sourceRows, rows.length);
  if (columns !== undefined) {
    attachTableColumns(rows, columns);
  }
  return revivePickData({kind: 'points', rows});
}

function readSelectedColumns(
  sourceRows: readonly Readonly<Record<string, unknown>>[],
  selectedCount: number
) {
  const columns = readTableColumns(sourceRows);
  if (columns === undefined && selectedCount === 0) {
    return describeTableColumns(sourceRows);
  }
  return columns;
}

function computeAxisValue(
  axes: readonly ChartPickAxis[] | undefined,
  parts: readonly ChartPickPart[],
  mode: 'axis' | 'xy'
): unknown {
  const x: Extract<PickData, {kind: 'axis'}> = {
    kind: 'axis',
    axis: axes?.[0],
    part: parts[0] ?? {kind: 'all'}
  };
  if (mode === 'axis') {
    return revivePickData(x);
  }
  const y: Extract<PickData, {kind: 'axis'}> = {
    kind: 'axis',
    axis: axes?.[1],
    part: parts[1] ?? {kind: 'all'}
  };
  return revivePickData({kind: 'xy', x, y});
}

function readXField(spec: ChartSpec): string | undefined {
  const field = readVegaEncoding(spec, 'x')?.definition.field;
  return typeof field === 'string' ? field : undefined;
}

/** @sideEffect Captures row order and declared columns while retaining each source row's identity. */
export function captureSourceRows(
  spec: Readonly<Record<string, unknown>>
): readonly Readonly<Record<string, unknown>>[] | undefined {
  const source = readSpecRows(spec);
  if (source === undefined) {
    return undefined;
  }
  const rows = source.slice();
  const columns = readTableColumns(source);
  if (columns !== undefined) {
    return attachTableColumns(rows, columns);
  }
  return rows;
}
