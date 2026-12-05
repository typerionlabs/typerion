/*
 * The controls a native language's cell makes, inside its Worker. TypeScript's own control makes each
 * one, from the start the runtime will give it again, so a control takes the same options, defaults
 * and refusals in every language. The runtime replays the calls this reports, as it does a file
 * control's.
 */

import type {ResultColumn} from '@typerionlabs/format';
import * as v from 'valibot';

import {formatWallClock} from '#/lib/calendar.ts';
import {createChartPick, readChartPickOptions} from '#/sandbox/chartSelection.ts';
import {createControls} from '#/sandbox/controls.ts';
import type {ControlPlacer, ControlRecord} from '#/sandbox/controls.ts';
import {listKeptStarts, makeControl} from '#/sandbox/controlSession.ts';
import {prepareNativeChart} from '#/sandbox/nativeChart.ts';
import type {NativeChart} from '#/sandbox/nativeChart.ts';
import {makeNativeChartPick} from '#/sandbox/nativeChartPick.ts';
import {readPickData} from '#/sandbox/pickValue.ts';
import type {PickData} from '#/sandbox/pickValue.ts';
import {untrack} from '#/sandbox/signals.ts';
import {chartPickAxesSchema, chartPickValueSchema} from '#/schemas/chartPicks.ts';
import type {ChartPickAxis, ChartPickPart} from '#/schemas/chartPicks.ts';
import type {ControlSnapshot, NativeValueControl} from '#/schemas/controls.ts';
import {FIGURE_CAPS} from '#/schemas/limits.ts';

/*
 * Types.
 */

/**
 * Where a control starts, in a form any language reads: a day as its ISO text, and a time as the
 * moment since 1970 in milliseconds, with the zone its clock reads in and what that clock reads then,
 * so a language without the zone's rules still knows its offset.
 */
export type NativeStart =
  | {
      readonly kind: 'datetime';
      readonly epochMs: number;
      readonly timeZone: string;
      readonly wallClock: string;
    }
  | {
      readonly kind: 'chartPick';
      readonly value:
        | {
            readonly pick: readonly ChartPickPart[];
            readonly columns: readonly ResultColumn[];
            readonly axes: readonly ChartPickAxis[];
          }
        | PickData
        | undefined;
    }
  | {readonly kind: Exclude<ControlRecord['kind'], 'datetime' | 'chartPick'>; readonly value: unknown};

export type NativeControls = {
  /**
   * Makes the body's control `id`, the `nth` with its label, and returns where it starts.
   * @sideEffect Records the call for `calls`.
   * @throws TypeScript's own refusal when the options don't fit the control.
   */
  readonly make: (
    kind: NativeValueControl['kind'],
    id: number,
    nth: number,
    options: Readonly<Record<string, unknown>>
  ) => NativeStart;
  /** Each control made, in call order, for the runtime to make again. */
  readonly calls: () => readonly NativeValueControl[];
  /** The one captured native chart. Figure and backing stay out of the control call list. */
  readonly readChart: () => Pick<NativeChart, 'display' | 'table'> | undefined;
  /** @sideEffect Resolves a native chart's scales before its picks leave the language lane. */
  readonly prepareChart: () => Promise<PickData | undefined>;
};

type DiscoverAxes = (
  specJson: string,
  channels: readonly ('x' | 'y' | 'color')[]
) => Promise<readonly ChartPickAxis[]>;

/*
 * Constants.
 */

const knownNativeAxes = new Map<string, readonly ChartPickAxis[]>();
const KNOWN_NATIVE_AXES_LIMIT = 32;

/** One run's controls, from the controls the cell kept from its last run. */
export function createNativeControls(
  kept: readonly ControlSnapshot[],
  discoverAxes?: (
    specJson: string,
    channels: readonly ('x' | 'y' | 'color')[]
  ) => Promise<readonly ChartPickAxis[]>
): NativeControls {
  const calls: {items: readonly NativeValueControl[]} = {items: []};
  const pending: {id?: number; isPrepared: boolean; prepare?: () => Promise<PickData>} = {isPrepared: false};
  let chart: NativeChart | undefined;
  return {
    make: (kind, id, nth, options) => {
      const placement = createNativePlacement(kept, id, nth);
      if (kind === 'chartPick' && typeof options.specJson === 'string') {
        if (pending.prepare !== undefined || discoverAxes === undefined) {
          throw new Error('This native body cannot prepare another Vega-Lite pick.');
        }
        const prepared = prepareVegaPick(kept, id, nth, options, discoverAxes);
        calls.items = [...calls.items, prepared.call];
        pending.id = id;
        pending.prepare = async () => {
          const value = await prepared.prepare();
          pending.isPrepared = true;
          return value;
        };
        return {kind, value: prepared.initial};
      }
      if (kind === 'chartPick' && 'figure' in options) {
        if (chart !== undefined) {
          throw new Error('A native body binds one chart. Put another chart in its own cell.');
        }
        const captured = prepareNativeChart(id, options);
        const binding = createChartPick({
          placer: placement.placer,
          bindingId: 'native-start',
          source: captured.source,
          options: captured.call.options,
          readIsCurrent: () => true
        });
        try {
          const start = readChartStart(placement.read(), captured.columns);
          chart = captured;
          calls.items = [...calls.items, captured.call];
          return start;
        } finally {
          binding.dispose();
        }
      }
      if (kind === 'chartPick') {
        makeNativeChartPick(placement.placer, options);
      } else {
        makeControl(createControls(placement.placer), kind, options);
      }
      const record = placement.read();
      calls.items = [...calls.items, {kind, id, options}];
      return readStart(record, options);
    },
    calls: () => calls.items.filter(call => pending.isPrepared || call.id !== pending.id),
    readChart: () => (chart === undefined ? undefined : {display: chart.display, table: chart.table}),
    prepareChart: async () => pending.prepare?.()
  };
}

/*
 * Helpers.
 */

function createNativePlacement(kept: readonly ControlSnapshot[], id: number, nth: number) {
  let made: ControlRecord | undefined;
  const placer: ControlPlacer = {
    claim: (kind, label, declaration) => ({
      id,
      starts: listKeptStarts(kept, kind, label, label === undefined ? id : nth, declaration),
      readIsBodyOpen: () => true
    }),
    add: record => {
      made = record;
    }
  };
  return {
    placer,
    read: (): ControlRecord => {
      if (made === undefined) {
        throw new Error('The native control registered no record.');
      }
      return made;
    }
  };
}

function readChartStart(record: ControlRecord, columns: readonly ResultColumn[]): NativeStart {
  const shown = record.describe(record.label);
  const value = record.keep();
  if (shown.kind !== 'chartPick' || !v.is(chartPickValueSchema, value)) {
    throw new Error('The native chart registered no canonical pick.');
  }
  return {kind: 'chartPick', value: {pick: value.pick, columns, axes: shown.axes}};
}

function readStart(record: ControlRecord, options: Readonly<Record<string, unknown>>): NativeStart {
  if (record.kind === 'datetime') {
    const instant = untrack(() => record.handle.get()) as Date;
    const timeZone =
      typeof options.timeZone === 'string'
        ? options.timeZone
        : Intl.DateTimeFormat().resolvedOptions().timeZone;
    return {
      kind: 'datetime',
      epochMs: instant.getTime(),
      timeZone,
      wallClock: formatWallClock(instant, timeZone)
    };
  }
  if (record.kind === 'chartPick') {
    return {kind: record.kind, value: readPickData(untrack(() => record.handle.get()))};
  }
  // A day crosses as its wire text, the same as the host shows it. Every other value is plain data.
  const isDay = record.kind === 'date' || record.kind === 'dateRange';
  return {kind: record.kind, value: isDay ? record.keep() : untrack(() => record.handle.get())};
}

/** @sideEffect Retains native intent while Vega discovers the chart's scales on the runtime thread. */
function prepareVegaPick(
  kept: readonly ControlSnapshot[],
  id: number,
  nth: number,
  options: Readonly<Record<string, unknown>>,
  discoverAxes: DiscoverAxes
) {
  const {specJson, ...given} = options;
  if (typeof specJson !== 'string' || specJson.length > FIGURE_CAPS['vega-lite'].length) {
    throw new RangeError('This Vega-Lite chart exceeds the figure limit.');
  }
  const intent = readChartPickOptions(given);
  if (intent.pick === 'point' || intent.pick === 'points') {
    const current = createNativePlacement(kept, id, nth);
    const binding = createChartPick({
      placer: current.placer,
      bindingId: 'native-start',
      source: {kind: 'spec', spec: JSON.parse(specJson), specJson},
      options: intent,
      readIsCurrent: () => true
    });
    try {
      const initial = readPickData(untrack(() => binding.value.get()))!;
      return {
        initial,
        call: {kind: 'chartPick', id, options: {...intent, specJson}} satisfies NativeValueControl,
        prepare: async () => initial
      };
    } finally {
      binding.dispose();
    }
  }
  const channels = intent.pick === 'xy' ? (['x', 'y'] as const) : [intent.pick];
  const key = `${channels.join(',')}\0${specJson}`;
  const axes: {value: readonly ChartPickAxis[] | undefined} = {value: knownNativeAxes.get(key)};
  const readValue = (): PickData => {
    const current = createNativePlacement(kept, id, nth);
    const binding = createChartPick({
      placer: current.placer,
      bindingId: 'native-start',
      source: {kind: 'read', axes: axes.value, rows: []},
      options: intent,
      readIsCurrent: () => true
    });
    try {
      return readPickData(untrack(() => binding.value.get()))!;
    } finally {
      binding.dispose();
    }
  };
  return {
    initial: readValue(),
    call: {
      kind: 'chartPick',
      id,
      get options() {
        return {...intent, axes: axes.value};
      }
    } satisfies NativeValueControl,
    prepare: async (): Promise<PickData> => {
      if (axes.value === undefined) {
        const parsed = v.safeParse(chartPickAxesSchema, await discoverAxes(specJson, channels));
        if (!parsed.success) {
          throw new TypeError('The runtime returned unreadable Vega-Lite axes.');
        }
        axes.value = parsed.output;
      }
      knownNativeAxes.set(key, axes.value);
      if (knownNativeAxes.size > KNOWN_NATIVE_AXES_LIMIT) {
        knownNativeAxes.delete(knownNativeAxes.keys().next().value!);
      }
      return readValue();
    }
  };
}
