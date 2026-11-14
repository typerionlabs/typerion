/*
 * The controls a native language's cell makes, inside its Worker. TypeScript's own control makes each
 * one, from the start the runtime will give it again, so a control takes the same options, defaults
 * and refusals in every language. The runtime replays the calls this reports, as it does a file
 * control's.
 */

import {formatWallClock} from '#/lib/calendar.ts';
import {createControls} from '#/sandbox/controls.ts';
import type {ControlPlacer, ControlRecord} from '#/sandbox/controls.ts';
import {listKeptStarts, makeControl} from '#/sandbox/controlSession.ts';
import {makeNativeChartPick} from '#/sandbox/nativeChartPick.ts';
import {readPickData} from '#/sandbox/pickValue.ts';
import {untrack} from '#/sandbox/signals.ts';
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
  | {readonly kind: Exclude<ControlRecord['kind'], 'datetime'>; readonly value: unknown};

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
};

/** One run's controls, from the controls the cell kept from its last run. */
export function createNativeControls(kept: readonly ControlSnapshot[]): NativeControls {
  const calls: NativeValueControl[] = [];
  return {
    make: (kind, id, nth, options) => {
      const made: {record: ControlRecord | undefined} = {record: undefined};
      const placer: ControlPlacer = {
        claim: (claimedKind, label) => ({
          id,
          starts: listKeptStarts(kept, claimedKind, label, label === undefined ? id : nth),
          isBodyOpen: () => true
        }),
        add: record => {
          made.record = record;
        }
      };
      if (kind === 'chartPick') {
        makeNativeChartPick(placer, options);
      } else {
        makeControl(createControls(placer), kind, options);
      }
      if (made.record === undefined) {
        throw new Error(`${kind} made no control.`);
      }
      calls.push({kind, id, options});
      return readStart(made.record, options);
    },
    calls: () => calls
  };
}

/*
 * Helpers.
 */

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
