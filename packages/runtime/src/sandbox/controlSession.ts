/*
 * The controls of one run of a cell and the reader's values from its last run. Author labels identify
 * controls before the body reads them. Unlabeled controls guess by position and reconcile export
 * identity after the body. Reader moves arriving during a run follow the kept control to its new
 * record.
 */

import * as v from 'valibot';

import {checkIsSameControlValue, createControls} from '#/sandbox/controls.ts';
import type {ControlDeclaration, ControlPlacer, ControlRecord} from '#/sandbox/controls.ts';
import {makeNativeChartPick} from '#/sandbox/nativeChartPick.ts';
import type {effect} from '#/sandbox/signals.ts';
import {untrack} from '#/sandbox/signals.ts';
import {checkIsControlValue, controlValueSchema, fileChoiceSchema} from '#/schemas/controls.ts';
import type {
  ControlDescriptor,
  ControlKind,
  ControlSnapshot,
  ControlValue,
  NativeFileControl,
  NativeValueControl
} from '#/schemas/controls.ts';
import {MAX_CONTROLS} from '#/schemas/limits.ts';

/*
 * Types.
 */

type NativeChartFactory = NonNullable<Parameters<ControlSession['acceptNative']>[3]>;

export type ControlSession = {
  readonly placer: ControlPlacer;
  /** @sideEffect Closes authored control calls while preparation may continue. */
  readonly endBody: () => void;
  readonly keep: () => readonly ControlSnapshot[];
  /** Keeps the body's consumed choices stable until terminal publication succeeds. */
  readonly acknowledge: () => readonly ControlSnapshot[];
  /** @sideEffect Releases consumed references, keeping undeclared native choices until disposal. */
  readonly releaseBody: (phase?: 'published' | 'disposed') => void;
  readonly nativeStarts: () => readonly ControlSnapshot[];
  /**
   * Admits the controls one native body reported, in their shared call order. A value control is made
   * again by TypeScript's own control, from the same start the body read.
   * @sideEffect Adds a record for each call, without reopening authored TS controls.
   * @throws When the calls don't make one unbroken call order, or a value control's options refuse.
   */
  readonly acceptNative: (
    files: readonly NativeFileControl[],
    values?: readonly NativeValueControl[],
    chartBindingId?: string,
    chart?: (call: Extract<NativeValueControl, {readonly kind: 'chartPick'}>, placer: ControlPlacer) => void
  ) => void;
  /**
   * Each control as the host draws it after the body. An unlabeled control takes its export's kept
   * value when its positional guess belonged to a different export.
   * Previous IDs remain active until this reconciliation.
   * @sideEffect May set controls' signals, which notifies their readers.
   */
  readonly finish: (namespace: Readonly<Record<string, unknown>>) => ControlDescriptor[];
  /** The current descriptor without reconciling the body's kept values. */
  readonly read: (controlId: number) => ControlDescriptor | undefined;
  /**
   * Each control a failed run made and where it stands, the two read from the same records so a
   * control is never paired with another's value. None while a native body's controls aren't admitted,
   * so the host keeps showing the last run's.
   */
  readonly describeKept: () =>
    | {readonly controls: ControlDescriptor[]; readonly controlState: ControlSnapshot[]}
    | undefined;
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
  /**
   * Tells `onChange` whenever a value control's value changes, however it changed, as a playing clock's
   * seconds do, which `watch` doesn't show the host. A native body reads its values only as it runs.
   * @sideEffect Starts an effect for each value control through `runEffect`, which stops them.
   */
  readonly follow: (runEffect: typeof effect, onChange: () => void) => void;
};

/** A kept control, the move the host sent it while the body ran, and the record that took it. */
type KeptEntry = ControlSnapshot & {move: ControlValue | undefined; takenBy: ControlRecord | undefined};

/*
 * Constants.
 */

const NO_STARTS: readonly ControlValue[] = [];

export function createControlSession(
  cellName: string,
  kept: readonly ControlSnapshot[],
  mode: 'body' | 'native' = 'body',
  retention: 'author' | 'reader' = 'author'
): ControlSession {
  const entries: KeptEntry[] = kept.map(control => ({...control, move: undefined, takenBy: undefined}));
  const records: ControlRecord[] = [];
  const startedFrom = new Map<ControlRecord, KeptEntry>();
  const exportNameByRecord = new Map<ControlRecord, string>();
  /** What the host last showed of each control, so a move it sent never echoes back. */
  const shownById = new Map<number, string>();
  const state: {
    isBodyDone: boolean;
    hasReconciled: boolean;
    isNativePending: boolean;
    claimed: KeptEntry | undefined;
  } = {
    isBodyDone: false,
    hasReconciled: false,
    isNativePending: mode === 'native',
    claimed: undefined
  };
  const releaseStarts = (): void => {
    entries.length = 0;
    startedFrom.clear();
    state.claimed = undefined;
  };

  const readIsBodyOpen = (): boolean => !state.isBodyDone;
  const placer: ControlPlacer = {
    claim: (kind, label, declaration) => {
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
      return {
        id,
        starts: readStarts(entry, declaration, retention),
        readIsBodyOpen: readIsBodyOpen
      };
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

  const makeNativeValue = (
    call: NativeValueControl,
    chartBindingId: string | undefined,
    chart: NativeChartFactory | undefined
  ): void => {
    const {id} = call;
    const nativePlacer: ControlPlacer = {
      claim: (claimedKind, label, declaration) => {
        const occurrence = records.filter(record => record.label === label).length;
        state.claimed = findKept(entries, claimedKind, label, label === undefined ? id : occurrence);
        return {
          id,
          starts: readStarts(state.claimed, declaration, retention),
          readIsBodyOpen: () => false
        };
      },
      add: placer.add
    };
    if (call.kind === 'chartPick') {
      if ('source' in call) {
        if (chart === undefined) {
          throw new Error('A native chart pick needs its current figure source.');
        }
        chart(call, nativePlacer);
      } else {
        makeNativeChartPick(nativePlacer, call.options, chartBindingId);
      }
      return;
    }
    makeControl(createControls(nativePlacer), call.kind, call.options);
  };

  return {
    placer,
    endBody: () => {
      state.isBodyDone = true;
    },
    nativeStarts: () =>
      entries.map(entry => ({
        kind: entry.kind,
        id: entry.id,
        label: entry.label,
        exportName: entry.exportName,
        defaultValue: retention === 'author' ? entry.defaultValue : undefined,
        value: entry.move ?? entry.value
      })),
    acceptNative: (files, values = [], chartBindingId, chart) => {
      if (!state.isNativePending || records.length !== 0) {
        throw new Error('A native body admits its controls exactly once.');
      }
      const calls: readonly (NativeFileControl | NativeValueControl)[] = [...files, ...values].toSorted(
        (first, second) => first.id - second.id
      );
      for (const descriptor of calls) {
        if (records.length >= MAX_CONTROLS || descriptor.id !== records.length) {
          throw new Error('Native controls must retain their actual call order.');
        }
        if (descriptor.kind !== 'file') {
          makeNativeValue(descriptor, chartBindingId, chart);
          continue;
        }
        const entry = entries.find(
          candidate =>
            candidate.kind === 'file' &&
            v.is(fileChoiceSchema, candidate.value) &&
            candidate.value.key === descriptor.key
        );
        const nativePlacer: ControlPlacer = {
          claim: () => {
            state.claimed = entry;
            let starts: readonly ControlValue[] = [
              {files: [], key: descriptor.key, revision: descriptor.revision}
            ];
            if (entry !== undefined) {
              starts = listStarts(entry);
            }
            return {
              id: descriptor.id,
              starts,
              readIsBodyOpen: () => false
            };
          },
          add: placer.add
        };
        createControls(nativePlacer).file({
          accept: descriptor.accept,
          multiple: descriptor.count === 'several',
          label: descriptor.label
        });
        const record = records[descriptor.id];
        if (record !== undefined && descriptor.exportName !== undefined) {
          exportNameByRecord.set(record, descriptor.exportName);
        }
      }
      state.isNativePending = false;
      releaseStarts();
    },
    keep: () => {
      if (state.isNativePending) {
        return entries.map(entry => ({
          kind: entry.kind,
          id: entry.id,
          label: entry.label,
          exportName: entry.exportName,
          defaultValue: retention === 'author' ? entry.defaultValue : undefined,
          value: entry.move ?? entry.value
        }));
      }
      return records.flatMap(
        record => keepControl(record, exportNameByRecord.get(record), 'current', retention) ?? []
      );
    },
    acknowledge: () =>
      records.flatMap(record => keepControl(record, exportNameByRecord.get(record), 'body', retention) ?? []),
    releaseBody: (phase = 'published') => {
      if (phase === 'disposed' || !state.isNativePending) {
        releaseStarts();
      }
      for (const record of records) {
        delete record.bodyValue;
      }
    },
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
          restoreByExport(record, exportName, entries, startedFrom.get(record), retention);
        }
      }
      state.hasReconciled = true;
      if (state.isBodyDone) {
        releaseStarts();
      }
      return records.map(record => record.describe(record.label ?? exportNameByRecord.get(record)));
    },
    describeKept: () => {
      if (state.isNativePending) {
        return undefined;
      }
      return {
        controls: records.map(record => record.describe(record.label ?? exportNameByRecord.get(record))),
        controlState: records.flatMap(
          record => keepControl(record, exportNameByRecord.get(record), 'current', retention) ?? []
        )
      };
    },
    read: controlId => {
      const record = records[controlId];
      if (record === undefined) {
        return undefined;
      }
      return record.describe(record.label ?? exportNameByRecord.get(record));
    },
    setControl: (controlId, value) => {
      if (mode === 'body' && !state.hasReconciled) {
        return holdMove(entries, controlId, value);
      }
      if (!state.isBodyDone || state.isNativePending) {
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
    follow: (runEffect, onChange) => {
      for (const record of records.filter(candidate => candidate.kind !== 'file')) {
        const seen: {isFirst: boolean} = {isFirst: true};
        runEffect(() => {
          record.handle.get();
          if (seen.isFirst) {
            seen.isFirst = false;
            return;
          }
          onChange();
        });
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
 * What a native body's control starts from, as `acceptNative` will start it: the kept control in its
 * place, found by its label's `nth` use, or by position for an unlabeled one.
 */
export function listKeptStarts(
  kept: readonly ControlSnapshot[],
  kind: ControlKind,
  label: string | undefined,
  nth: number,
  declaration?: ControlDeclaration
): readonly ControlValue[] {
  const entries = kept.map(control => ({...control, move: undefined, takenBy: undefined}));
  const entry = findKept(entries, kind, label, nth);
  return readStarts(entry, declaration, 'author');
}

/**
 * Makes one value control by its `typerion.input` name, with the options a native body gave it.
 * @sideEffect Adds the control through `controls`' placer.
 * @throws TypeScript's own refusal when the options don't fit the control.
 */
export function makeControl(
  controls: ReturnType<typeof createControls>,
  kind: NativeValueControl['kind'],
  options: Readonly<Record<string, unknown>>
): unknown {
  if (kind === 'chartPick') {
    throw new TypeError('A native chart pick needs its plotted axes or captured figure source.');
  }
  // Each control checks its own options at run time, as it does for a TypeScript cell's.
  return (controls[kind] as (given: unknown) => unknown)(options);
}

/**
 * The placer an imported notebook's cell makes controls with. Once its own body has ended, a control
 * its function makes belongs to the cell whose body is running, which called it. With none running,
 * as from a callback, it refuses, naming the notebook as its importer wrote it.
 */
export function createImportedPlacer(
  own: ControlPlacer,
  readIsOwnBodyOpen: () => boolean,
  readRunning: () => ControlPlacer | undefined,
  notebook: string
): ControlPlacer {
  const state: {target: ControlPlacer} = {target: own};
  return {
    claim: (kind, label, declaration) => {
      state.target = readIsOwnBodyOpen() ? own : (readRunning() ?? refuseOutsideRun(notebook));
      return state.target.claim(kind, label, declaration);
    },
    add: record => state.target.add(record)
  };
}

/**
 * The kept control a new one takes the place of: the `nth` with its author label, or for an unlabeled
 * control, the unlabeled one at the same position.
 */
function findKept(
  entries: readonly KeptEntry[],
  kind: ControlKind,
  label: string | undefined,
  nth: number
): KeptEntry | undefined {
  if (label !== undefined) {
    const entry = entries.filter(candidate => candidate.label === label)[nth];
    return entry?.kind === kind ? entry : undefined;
  }
  const entry = entries.find(candidate => candidate.label === undefined && candidate.id === nth);
  return entry?.kind === kind ? entry : undefined;
}

/** A move that doesn't fit the new control falls back to where the reader left it. */
function listStarts(entry: KeptEntry): readonly ControlValue[] {
  return entry.move === undefined ? [entry.value] : [entry.move, entry.value];
}

function readStarts(
  entry: KeptEntry | undefined,
  declaration: ControlDeclaration | undefined,
  retention: 'author' | 'reader'
): readonly ControlValue[] {
  if (entry === undefined) {
    return NO_STARTS;
  }
  const starts = listStarts(entry);
  if (retention === 'reader' || entry.defaultValue === undefined || declaration === undefined) {
    return starts;
  }
  if (!checkIsSameControlValue(entry.defaultValue, declaration.defaultValue, entry.kind)) {
    return NO_STARTS;
  }
  return starts.filter(declaration.accepts);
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
  if (entry.kind === 'file') {
    if (!v.is(fileChoiceSchema, value) || !v.is(fileChoiceSchema, entry.value)) {
      return false;
    }
    const previous = v.is(fileChoiceSchema, entry.move) ? entry.move : entry.value;
    if (value.key !== previous.key || value.revision <= previous.revision) {
      return false;
    }
  }
  entry.move = value;
  return entry.takenBy === undefined || entry.takenBy.apply(value);
}

/** @sideEffect Restarts the record when its place gave it another export's kept value. */
function restoreByExport(
  record: ControlRecord,
  exportName: string,
  entries: readonly KeptEntry[],
  guess: KeptEntry | undefined,
  retention: 'author' | 'reader'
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
  record.restart(readStarts(byExport, record.declaration, retention));
}

/** A control code left holding what no control shows starts from its default on the next run. */
function keepControl(
  record: ControlRecord,
  exportName: string | undefined,
  reading: 'current' | 'body',
  retention: 'author' | 'reader'
): ControlSnapshot | undefined {
  try {
    let value = record.bodyValue;
    if (reading === 'current' || value === undefined) {
      value = record.keep();
    }
    const snapshot = {kind: record.kind, id: record.id, label: record.label, exportName, value};
    if (retention === 'reader' || record.declaration === undefined) {
      return snapshot;
    }
    return {...snapshot, defaultValue: record.declaration.defaultValue};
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

function refuseOutsideRun(notebook: string): never {
  throw new Error(
    `A control is made as a cell runs, and no cell is running now. Call the function from ${notebook} while a cell runs, not from a callback.`
  );
}
