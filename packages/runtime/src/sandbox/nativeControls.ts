/*
 * The controls a native language's cell makes, inside its Worker. TypeScript's own control makes each
 * one, from the start the runtime will give it again, so a control takes the same options, defaults
 * and refusals in every language. The runtime replays the calls this reports, as it does a file
 * control's.
 */

import type {ResultColumn} from '@typerionlabs/format';
import * as v from 'valibot';

import {formatWallClock} from '#/lib/calendar.ts';
import {createChartPick} from '#/sandbox/chartSelection.ts';
import {createControls} from '#/sandbox/controls.ts';
import type {ControlPlacer, ControlRecord} from '#/sandbox/controls.ts';
import {listKeptStarts, makeControl} from '#/sandbox/controlSession.ts';
import {prepareNativeChart} from '#/sandbox/nativeChart.ts';
import type {NativeChart} from '#/sandbox/nativeChart.ts';
import {makeNativeChartPick} from '#/sandbox/nativeChartPick.ts';
import {readPickData} from '#/sandbox/pickValue.ts';
import type {PickData} from '#/sandbox/pickValue.ts';
import {untrack} from '#/sandbox/signals.ts';
import {chartPickValueSchema} from '#/schemas/chartPicks.ts';
import type {ChartPickAxis, ChartPickPart} from '#/schemas/chartPicks.ts';
import type {ControlSnapshot, NativeValueControl} from '#/schemas/controls.ts';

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
};

/** One run's controls, from the controls the cell kept from its last run. */
export function createNativeControls(kept: readonly ControlSnapshot[]): NativeControls {
  const calls: NativeValueControl[] = [];
  let chart: NativeChart | undefined;
  return {
    make: (kind, id, nth, options) => {
      const placement = createNativePlacement(kept, id, nth);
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
          isCurrent: () => true
        });
        try {
          const start = readChartStart(placement.read(), captured.columns);
          chart = captured;
          calls.push(captured.call);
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
      calls.push({kind, id, options});
      return readStart(record, options);
    },
    calls: () => calls,
    readChart: () => (chart === undefined ? undefined : {display: chart.display, table: chart.table})
  };
}

/*
 * Helpers.
 */

function createNativePlacement(kept: readonly ControlSnapshot[], id: number, nth: number) {
  let made: ControlRecord | undefined;
  const placer: ControlPlacer = {
    claim: (kind, label) => ({
      id,
      starts: listKeptStarts(kept, kind, label, label === undefined ? id : nth),
      isBodyOpen: () => true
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
