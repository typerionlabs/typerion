/*
 * The controls of one run of a cell, and where the reader left them on its last run. A control the
 * author labeled is found again by its label and how many of that label came before it. One bound to
 * an export is found by the export's name, once the body has run and the name is known, and until
 * then by its place. A reader's move can land while the body runs, before it makes the control: the
 * move names the control as the host last drew it, so it waits on that control's kept value.
 */

import * as v from 'valibot';

import type {ControlPlacer, ControlRecord} from '#/sandbox/controls.ts';
import type {effect} from '#/sandbox/signals.ts';
import {untrack} from '#/sandbox/signals.ts';
import {checkIsControlValue, controlValueSchema, MAX_CONTROLS} from '#/schemas/controls.ts';
import type {ControlDescriptor, ControlKind, ControlValue} from '#/schemas/controls.ts';

/*
 * Types.
 */

export type KeptControl = {
  readonly kind: ControlKind;
  readonly id: number;
  readonly label: string | undefined;
  /** The export the control was bound to, when its run finished. */
  readonly exportName: string | undefined;
  readonly value: ControlValue;
};

export type ControlSession = {
  readonly placer: ControlPlacer;
  readonly endBody: () => void;
  readonly keep: () => readonly KeptControl[];
  /**
   * Each control as the host draws it, once the body has run. A control bound to an export first
   * takes the kept value of the control that export was bound to, when its place gave it another's.
   * @sideEffect May set controls' signals, which notifies their readers.
   */
  readonly finish: (namespace: Readonly<Record<string, unknown>>) => ControlDescriptor[];
  /**
   * Takes the host's move. False when the control can't take the value, such as text for a slider.
   * @sideEffect Sets the control's signal, or holds the move for a control not made yet.
   */
  readonly setControl: (controlId: number, value: ControlValue) => boolean;
  /** @sideEffect Moves each playing clock on. */
  readonly tick: (deltaMs: number) => void;
  /**
   * Tells `onChange` of each change the host didn't make, as when code sets a choice's signal.
   * @sideEffect Starts an effect for each control through `runEffect`, which stops them.
   */
  readonly watch: (
    runEffect: typeof effect,
    onChange: (controlId: number, value: ControlValue) => void
  ) => void;
};

/** A kept control, the move the host sent it while the body ran, and the record that took it. */
type KeptEntry = KeptControl & {move: ControlValue | undefined; takenBy: ControlRecord | undefined};

/*
 * Constants.
 */

const NO_STARTS: readonly ControlValue[] = [];

export function createControlSession(cellName: string, kept: readonly KeptControl[]): ControlSession {
  const entries: KeptEntry[] = kept.map(control => ({...control, move: undefined, takenBy: undefined}));
  const records: ControlRecord[] = [];
  const startedFrom = new Map<ControlRecord, KeptEntry>();
  const exportNameByRecord = new Map<ControlRecord, string>();
  /** What the host last showed of each control, so a move it sent never echoes back. */
  const shownById = new Map<number, string>();
  const state: {isBodyDone: boolean; claimed: KeptEntry | undefined} = {
    isBodyDone: false,
    claimed: undefined
  };

  const placer: ControlPlacer = {
    claim: (kind, label) => {
      if (state.isBodyDone) {
        throw new Error(
          `A control is made as its cell runs, and cell:${cellName} has finished. Make it at the top of the cell.`
        );
      }
      if (records.length >= MAX_CONTROLS) {
        throw new RangeError(`A cell makes at most ${MAX_CONTROLS} controls.`);
      }
      const id = records.length;
      const occurrence = records.filter(record => record.label === label).length;
      const entry = findKept(entries, kind, label, label === undefined ? id : occurrence);
      state.claimed = entry;
      return {id, starts: entry === undefined ? NO_STARTS : listStarts(entry)};
    },
    add: record => {
      records.push(record);
      if (state.claimed !== undefined) {
        startedFrom.set(record, state.claimed);
        state.claimed.takenBy = record;
      }
      state.claimed = undefined;
    }
  };

  return {
    placer,
    endBody: () => {
      state.isBodyDone = true;
    },
    keep: () => records.flatMap(record => keepControl(record, exportNameByRecord.get(record)) ?? []),
    finish: namespace => {
      const exportNameByHandle = new Map<unknown, string>();
      for (const [exportName, value] of Object.entries(namespace)) {
        if (!exportNameByHandle.has(value)) {
          exportNameByHandle.set(value, exportName);
        }
      }
      for (const record of records) {
        const exportName = exportNameByHandle.get(record.handle);
        if (exportName !== undefined) {
          exportNameByRecord.set(record, exportName);
        }
        if (record.label === undefined && exportName !== undefined) {
          restoreByExport(record, exportName, entries, startedFrom.get(record));
        }
      }
      return records.map(record => record.describe(record.label ?? exportNameByRecord.get(record)));
    },
    setControl: (controlId, value) => {
      if (!state.isBodyDone) {
        return holdMove(entries, controlId, value);
      }
      const record = records[controlId];
      if (record === undefined || !record.apply(value)) {
        return false;
      }
      shownById.set(controlId, JSON.stringify(untrack(() => record.watch())));
      return true;
    },
    tick: deltaMs => {
      for (const record of records) {
        record.tick?.(deltaMs);
      }
    },
    watch: (runEffect, onChange) => {
      for (const record of records) {
        shownById.set(record.id, JSON.stringify(untrack(() => record.watch())));
        runEffect(() => {
          const value = readShown(record);
          const text = JSON.stringify(value);
          if (value === undefined || text === shownById.get(record.id)) {
            return;
          }
          shownById.set(record.id, text);
          onChange(record.id, value);
        });
      }
    }
  };
}

/*
 * Helpers.
 */

/**
 * The kept control a new one takes the place of: the `nth` of the same label, or for an unlabeled
 * one, the unlabeled control at the same place.
 */
function findKept(
  entries: readonly KeptEntry[],
  kind: ControlKind,
  label: string | undefined,
  nth: number
): KeptEntry | undefined {
  const entry =
    label === undefined
      ? entries.find(candidate => candidate.label === undefined && candidate.id === nth)
      : entries.filter(candidate => candidate.label === label)[nth];
  return entry?.kind === kind ? entry : undefined;
}

/** A move that doesn't fit the new control falls back to where the reader left it. */
function listStarts(entry: KeptEntry): readonly ControlValue[] {
  return entry.move === undefined ? [entry.value] : [entry.move, entry.value];
}

/**
 * A move names the control by its id on the run before, which the host drew. A move for no control
 * the host drew has nothing to move.
 * @sideEffect Moves the control that took the kept one's place, or holds the move on the kept one.
 */
function holdMove(entries: readonly KeptEntry[], controlId: number, value: ControlValue): boolean {
  const entry = entries.find(candidate => candidate.id === controlId);
  if (entry === undefined) {
    return true;
  }
  entry.move = value;
  return entry.takenBy === undefined || entry.takenBy.apply(value);
}

/** @sideEffect Restarts the record when its place gave it another export's kept value. */
function restoreByExport(
  record: ControlRecord,
  exportName: string,
  entries: readonly KeptEntry[],
  guess: KeptEntry | undefined
): void {
  // A guess from a run that never finished has no export to check it by, so it stands.
  if (guess !== undefined && (guess.exportName === exportName || guess.exportName === undefined)) {
    return;
  }
  const byExport = entries.find(
    entry => entry.label === undefined && entry.exportName === exportName && entry.kind === record.kind
  );
  if (byExport === undefined && guess === undefined) {
    return;
  }
  record.restart(byExport === undefined ? NO_STARTS : listStarts(byExport));
}

/** A control code left holding what no control shows starts from its default on the next run. */
function keepControl(record: ControlRecord, exportName: string | undefined): KeptControl | undefined {
  try {
    return {kind: record.kind, id: record.id, label: record.label, exportName, value: record.keep()};
  } catch {
    return undefined;
  }
}

/**
 * Code may set a control's signal to what no control shows, such as `NaN` on a slider, which the host
 * would refuse. The control then stays as the host last drew it.
 */
function readShown(record: ControlRecord): ControlValue | undefined {
  try {
    const value = record.watch();
    const isShown = v.is(controlValueSchema, value) && checkIsControlValue(record.describe(undefined), value);
    return isShown ? value : undefined;
  } catch {
    return undefined;
  }
}
