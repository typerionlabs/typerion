/*
 * The controls a cell makes. The host draws each one, so here a control is a signal and a record of
 * what to draw. A control starts where the reader left it, so editing a cell never resets a slider.
 */

import * as v from 'valibot';

import {
  checkIsIsoDay,
  checkIsSameDay,
  checkIsSameMinute,
  checkIsTimeZone,
  checkIsWallClock,
  formatWallClock,
  readDay,
  readWallClock,
  toDate,
  toDay,
  toInstant
} from '#/lib/calendar.ts';
import {createReaderFileKey} from '#/sandbox/readerFiles.ts';
import {registerSignal, signal, untrack} from '#/sandbox/signals.ts';
import type {Signal, StateSignal} from '#/sandbox/signals.ts';
import {
  fitToTrack,
  checkIsAcceptedFile,
  describeFileChoice,
  fileChoiceSchema,
  ICON_NAMES,
  MAX_CONTROL_TEXT_LENGTH,
  MAX_OPTIONS,
  MAX_TEXT_LINES
} from '#/schemas/controls.ts';
import type {ControlDescriptor, ControlKind, ControlValue, IconName} from '#/schemas/controls.ts';
import {MAX_CONTROL_LABEL_LENGTH} from '#/schemas/limits.ts';

/*
 * Types.
 */

export type ControlDeclaration = {
  readonly defaultValue: ControlValue;
  readonly accepts: (value: ControlValue) => boolean;
};

export type ControlRecord = {
  readonly kind: ControlKind;
  readonly id: number;
  /** Finds the control again on the cell's next run, wherever it moved. */
  readonly label: string | undefined;
  readonly declaration?: ControlDeclaration;
  readonly handle: Signal<unknown>;
  readonly describe: (label: string | undefined) => ControlDescriptor;
  readonly keep: () => ControlValue;
  /** Keeps the owning body's consumed choice stable while exports rebind its live control. */
  bodyValue?: ControlValue;
  /** Read so that an effect follows it. */
  readonly watch: () => ControlValue;
  /** Takes a value the host sent. False when it can't fit the control, such as text for a slider. */
  readonly apply: (value: ControlValue) => boolean;
  /** Starts over from the first of `starts` that fits, or the author's default when none does. */
  readonly restart: (starts: readonly ControlValue[]) => void;
  readonly tick: ((deltaMs: number) => void) | undefined;
};

export type ControlPlacer = {
  /** @throws When the cell can make no more controls now. */
  readonly claim: (
    kind: ControlKind,
    label: string | undefined,
    declaration?: ControlDeclaration
  ) => {
    readonly id: number;
    /** What the control may start from, the likeliest first: a reader's move, then where they left it. */
    readonly starts: readonly ControlValue[];
    /** Whether the body of the cell that holds this control is still running. */
    readonly readIsBodyOpen: () => boolean;
  };
  readonly add: (record: ControlRecord) => void;
};

type SliderOptions = {
  readonly min: number;
  readonly max: number;
  readonly value: number | readonly [number, number];
  readonly step?: number;
  readonly unit?: string;
  readonly label?: string;
  readonly scale?: 'linear' | 'log';
  readonly reverse?: boolean;
};

type NumberOptions = {
  readonly value: number;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly unit?: string;
  readonly label?: string;
};

type TextOptions = {
  readonly value: string;
  readonly lines?: number;
  readonly placeholder?: string;
  readonly label?: string;
};

type Day = Date | string;

type DateOptions = {
  readonly value: Day | readonly [Day, Day];
  readonly min?: Day;
  readonly max?: Day;
  readonly label?: string;
};

type DateTimeOptions = {readonly value: Date | string; readonly timeZone?: string; readonly label?: string};

type ColorOptions = {readonly value: string; readonly label?: string};

type FileOptions = {
  readonly accept?: readonly string[];
  readonly multiple?: boolean;
  readonly label?: string;
};

type PlayOptions = {
  readonly duration?: number;
  readonly loop?: boolean;
  readonly autoplay?: boolean;
  readonly label?: string;
};

type ChoiceOption = string | {readonly value: string; readonly label: string; readonly icon?: string};

type ChoiceOptions<T> = {
  readonly options: readonly ChoiceOption[];
  readonly value: T;
  readonly label?: string;
};

type Clock = StateSignal<number> & {readonly stop: () => void; readonly pause: () => void};

type FileSignal = Signal<File | readonly File[]> & {readonly isEmpty: boolean};

type ControlApi = {
  readonly slider: (options: SliderOptions) => StateSignal<number> | StateSignal<readonly [number, number]>;
  readonly number: (options: NumberOptions) => StateSignal<number>;
  readonly text: (options: TextOptions) => StateSignal<string>;
  readonly date: (options: DateOptions) => StateSignal<Date> | StateSignal<readonly [Date, Date]>;
  readonly datetime: (options: DateTimeOptions) => StateSignal<Date>;
  readonly color: (options: ColorOptions) => StateSignal<string>;
  readonly file: (options?: FileOptions) => FileSignal;
  readonly play: (options?: PlayOptions) => Clock;
  readonly choice: (options: ChoiceOptions<string>) => StateSignal<string>;
  readonly multiselect: (options: ChoiceOptions<readonly string[]>) => StateSignal<readonly string[]>;
  readonly toggle: (options: {readonly value: boolean; readonly label?: string}) => StateSignal<boolean>;
  readonly button: (options: {readonly label: string}) => Signal<number>;
};

type StateSpec<T> = {
  readonly kind: ControlKind;
  readonly label: string | undefined;
  readonly defaultValue: T;
  /** Bounds edits must not look like edits to the declared default. */
  readonly declaredDefault?: T;
  readonly fromWire: (value: ControlValue) => T | undefined;
  readonly toWire: (value: T) => ControlValue;
  readonly equals: ((first: T, second: T) => boolean) | undefined;
  /** The one form the signal holds a value in, whoever sets it. */
  readonly normalize: ((value: T) => T) | undefined;
  readonly describe: (shown: {
    readonly id: number;
    readonly label: string | undefined;
    readonly value: T;
  }) => ControlDescriptor;
};

type NumberPair = readonly [number, number];

type DayPair = readonly [string, string];

/*
 * Constants.
 */

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** Bounds no day passes, so a date with no `min` or `max` is checked as one with both. */
const EARLIEST_DAY = '0000-01-01';

const LATEST_DAY = '9999-12-31';

const MILLISECONDS_PER_SECOND = 1000;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** An empty file is a valid shared value even though an author's explicit `get()` must refuse it. */
const fileValues = new WeakMap<Signal<unknown>, () => unknown>();

export function createControls(placer: ControlPlacer) {
  const addState = <T>(spec: StateSpec<T>): StateSignal<T> => {
    const declaration: ControlDeclaration = {
      defaultValue: spec.toWire(spec.declaredDefault ?? spec.defaultValue),
      accepts: wire => {
        const fitted = spec.fromWire(wire);
        return fitted !== undefined && checkIsSameControlValue(wire, spec.toWire(fitted), spec.kind);
      }
    };
    const {id, starts} = placer.claim(spec.kind, spec.label, declaration);
    const pickStart = (candidates: readonly ControlValue[]): T =>
      candidates.map(spec.fromWire).find(fitted => fitted !== undefined) ?? spec.defaultValue;
    const value = createNormalizedSignal(pickStart(starts), spec);
    placer.add({
      kind: spec.kind,
      id,
      label: spec.label,
      declaration,
      handle: value,
      describe: label => spec.describe({id, label, value: untrack(() => value.get())}),
      keep: () => spec.toWire(untrack(() => value.get())),
      watch: () => spec.toWire(value.get()),
      apply: wire => {
        const next = spec.fromWire(wire);
        if (next === undefined) {
          return false;
        }
        value.set(next);
        return true;
      },
      restart: candidates => value.set(pickStart(candidates)),
      tick: undefined
    });
    return value;
  };

  return {
    slider: options => {
      checkSliderOptions(options);
      const {min, max, value, step, unit, label} = options;
      const shape = {
        min,
        max,
        step,
        unit,
        scale: options.scale ?? 'linear',
        isReversed: options.reverse === true
      };
      // Every value, the author's default and code's own sets among them, keeps to the track the host draws.
      const fit = (input: number): number => fitToTrack(input, {min, max, step});
      if (typeof value === 'number') {
        const defaultValue = fit(value);
        return addState<number>({
          kind: 'slider',
          label,
          defaultValue,
          declaredDefault: value,
          fromWire: wire => (typeof wire === 'number' ? fit(wire) : undefined),
          toWire: current => current,
          equals: undefined,
          normalize: fit,
          describe: shown => ({kind: 'slider', ...shown, ...shape, defaultValue})
        });
      }
      const pair = fitPair([value[0], value[1]], fit);
      return addState<NumberPair>({
        kind: 'range',
        label,
        defaultValue: pair,
        declaredDefault: value,
        fromWire: wire => fitNumberPair(wire, fit),
        toWire: current => [current[0], current[1]],
        equals: checkIsSamePair,
        normalize: current => fitPair(current, fit),
        describe: shown => ({
          kind: 'range',
          ...shown,
          value: [shown.value[0], shown.value[1]],
          ...shape,
          defaultValue: [pair[0], pair[1]]
        })
      });
    },
    number: options => {
      const {min, max, value, step, unit, label} = options;
      checkOptionalFinite('number', 'min', min);
      checkOptionalFinite('number', 'max', max);
      checkStep('number', step);
      checkText('number', 'unit', unit);
      checkText('number', 'label', label);
      const low = min ?? -Infinity;
      const high = max ?? Infinity;
      if (low >= high) {
        throw new RangeError(`number's min, ${low}, must be below its max, ${high}.`);
      }
      checkInRange('number', value, low, high);
      const fit = (input: number): number => fitToTrack(input, {min, max, step});
      const defaultValue = fit(value);
      return addState<number>({
        kind: 'number',
        label,
        defaultValue,
        declaredDefault: value,
        fromWire: wire => (typeof wire === 'number' ? fit(wire) : undefined),
        toWire: current => current,
        equals: undefined,
        normalize: fit,
        describe: shown => ({kind: 'number', ...shown, min, max, step, defaultValue, unit})
      });
    },
    text: options => {
      const {value, lines = 1, placeholder, label} = options;
      if (typeof value !== 'string') {
        throw new TypeError(`text's value must be text, and it is ${String(value)}.`);
      }
      if (value.length > MAX_CONTROL_TEXT_LENGTH) {
        throw new RangeError(`text's value holds at most ${MAX_CONTROL_TEXT_LENGTH} characters.`);
      }
      if (!Number.isInteger(lines) || lines < 1 || lines > MAX_TEXT_LINES) {
        throw new RangeError(
          `text's lines must be a whole number from 1 to ${MAX_TEXT_LINES}, and it is ${lines}.`
        );
      }
      checkText('text', 'placeholder', placeholder);
      checkText('text', 'label', label);
      return addState<string>({
        kind: 'text',
        label,
        defaultValue: value,
        fromWire: wire => (typeof wire === 'string' ? wire : undefined),
        // Code may set any text, and the host shows what fits a message.
        toWire: current => String(current).slice(0, MAX_CONTROL_TEXT_LENGTH),
        equals: undefined,
        normalize: undefined,
        describe: shown => ({
          kind: 'text',
          ...shown,
          value: String(shown.value).slice(0, MAX_CONTROL_TEXT_LENGTH),
          defaultValue: value,
          lines,
          placeholder
        })
      });
    },
    date: options => {
      checkText('date', 'label', options.label);
      const bounds = readDayBounds(options);
      const fitDay = (day: string): string => clampDay(day, bounds);
      if (!Array.isArray(options.value)) {
        const day = readBoundedDay(options.value as Day, bounds);
        return addState<Date>({
          kind: 'date',
          label: options.label,
          defaultValue: toDate(day),
          fromWire: wire =>
            typeof wire === 'string' && checkIsIsoDay(wire) ? toDate(fitDay(wire)) : undefined,
          toWire: current => readDay('value', current),
          equals: checkIsSameDay,
          normalize: current => toDate(fitDay(readDay('value', toDay(current)))),
          describe: shown => ({
            kind: 'date',
            id: shown.id,
            label: shown.label,
            value: readDay('value', shown.value),
            defaultValue: day,
            ...describeBounds(options)
          })
        });
      }
      if (options.value.length !== 2) {
        throw new TypeError("A date range takes a pair for its value, ['2026-10-26', '2026-11-01'].");
      }
      const start = readBoundedDay(options.value[0] as Day, bounds);
      const end = readBoundedDay(options.value[1] as Day, bounds);
      if (start > end) {
        throw new RangeError(`date's pair goes start then end, and ${start} is after ${end}.`);
      }
      const days: DayPair = [start, end];
      return addState<readonly [Date, Date]>({
        kind: 'dateRange',
        label: options.label,
        defaultValue: [toDate(start), toDate(end)],
        fromWire: wire => {
          const fitted = fitDayPair(wire, fitDay);
          return fitted === undefined ? undefined : [toDate(fitted[0]), toDate(fitted[1])];
        },
        toWire: current => readDayPair(current),
        equals: (first, second) => checkIsSameDay(first[0], second[0]) && checkIsSameDay(first[1], second[1]),
        normalize: current => {
          const fitted = readDayPair(current).map(fitDay).toSorted();
          return [toDate(fitted[0] ?? start), toDate(fitted[1] ?? end)];
        },
        describe: shown => ({
          kind: 'dateRange',
          id: shown.id,
          label: shown.label,
          value: readDayPair(shown.value),
          defaultValue: [days[0], days[1]],
          ...describeBounds(options)
        })
      });
    },
    datetime: options => {
      checkText('datetime', 'label', options.label);
      const timeZone = options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!checkIsTimeZone(timeZone)) {
        throw new RangeError(`datetime's timeZone, ${timeZone}, isn't a zone such as 'Europe/London'.`);
      }
      const defaultValue = toInstant(readWallClock(options.value, timeZone), timeZone);
      // A time the zone's clock skips, as 02:30 on a spring-forward night, is held as the moment it
      // means, so its Reset shows the clock as the value does.
      const heldClock = formatWallClock(defaultValue, timeZone);
      return addState<Date>({
        kind: 'datetime',
        label: options.label,
        defaultValue,
        fromWire: wire =>
          typeof wire === 'string' && checkIsWallClock(wire) ? toInstant(wire, timeZone) : undefined,
        toWire: current => formatWallClock(current, timeZone),
        equals: checkIsSameMinute,
        normalize: undefined,
        describe: shown => ({
          kind: 'datetime',
          id: shown.id,
          label: shown.label,
          value: formatWallClock(shown.value, timeZone),
          defaultValue: heldClock,
          timeZone: options.timeZone
        })
      });
    },
    color: options => {
      if (typeof options.value !== 'string' || !HEX_COLOR_PATTERN.test(options.value)) {
        throw new TypeError(
          `color's value must be six hex digits, such as '#4682b4', and it is ${String(options.value)}.`
        );
      }
      checkText('color', 'label', options.label);
      const defaultValue = options.value.toLowerCase();
      return addState<string>({
        kind: 'color',
        label: options.label,
        defaultValue,
        fromWire: wire =>
          typeof wire === 'string' && HEX_COLOR_PATTERN.test(wire) ? wire.toLowerCase() : undefined,
        toWire: current => current,
        equals: undefined,
        normalize: undefined,
        describe: shown => ({kind: 'color', ...shown, defaultValue})
      });
    },
    file: (options = {}) => createFileControl(placer, options),
    play: (options = {}) => createClock(placer, options),
    choice: options => {
      checkOptions('choice', options);
      checkIsOption('choice', options.options, options.value);
      const values = options.options.map(readOptionValue);
      return addState<string>({
        kind: 'choice',
        label: options.label,
        defaultValue: options.value,
        fromWire: wire => (typeof wire === 'string' && values.includes(wire) ? wire : undefined),
        toWire: current => current,
        equals: undefined,
        normalize: undefined,
        describe: shown => ({kind: 'choice', ...shown, options: options.options.map(describeOption)})
      });
    },
    multiselect: options => {
      checkOptions('multiselect', options);
      if (!Array.isArray(options.value)) {
        throw new TypeError("multiselect's value is a list of the options it starts with, such as ['a'].");
      }
      for (const picked of options.value) {
        checkIsOption('multiselect', options.options, picked);
      }
      const values = options.options.map(readOptionValue);
      const inOrder = (picks: readonly unknown[]): readonly string[] =>
        values.filter(value => picks.includes(value));
      return addState<readonly string[]>({
        kind: 'multiselect',
        label: options.label,
        defaultValue: inOrder(options.value),
        fromWire: wire => (Array.isArray(wire) ? inOrder(wire) : undefined),
        toWire: current => [...current],
        equals: checkIsSameList,
        normalize: undefined,
        describe: shown => ({
          kind: 'multiselect',
          ...shown,
          value: [...shown.value],
          options: options.options.map(describeOption)
        })
      });
    },
    toggle: options => {
      if (typeof options.value !== 'boolean') {
        throw new TypeError(`toggle's value is true or false, and it is ${String(options.value)}.`);
      }
      checkText('toggle', 'label', options.label);
      return addState<boolean>({
        kind: 'toggle',
        label: options.label,
        defaultValue: options.value,
        fromWire: wire => (typeof wire === 'boolean' ? wire : undefined),
        toWire: current => current,
        equals: undefined,
        normalize: undefined,
        describe: shown => ({kind: 'toggle', ...shown})
      });
    },
    button: options => {
      if (typeof options.label !== 'string' || options.label === '') {
        throw new TypeError('A button needs a label, the words on it.');
      }
      checkText('button', 'label', options.label);
      const {label} = options;
      return addState<number>({
        kind: 'button',
        label,
        defaultValue: 0,
        fromWire: wire =>
          typeof wire === 'number' && Number.isSafeInteger(wire) && wire >= 0 ? wire : undefined,
        toWire: current => current,
        equals: undefined,
        normalize: undefined,
        describe: shown => ({kind: 'button', id: shown.id, label, value: shown.value})
      });
    }
  } satisfies ControlApi;
}

/*
 * Helpers.
 */

/** Reads file emptiness without turning an unrelated import into an explicit `get()`. */
export function readControlSignal(value: Signal<unknown>): unknown {
  const read = fileValues.get(value);
  if (read === undefined) {
    return value.get();
  }
  return read();
}

/** @sideEffect Registers a reader-owned file signal and its control record. */
function createFileControl(placer: ControlPlacer, options: FileOptions): FileSignal {
  checkFileOptions(options);
  const {id, starts, readIsBodyOpen} = placer.claim('file', options.label);
  const count = options.multiple === true ? 'several' : 'one';
  const accept = [...(options.accept ?? [])];
  const fits = (wire: ControlValue): wire is v.InferOutput<typeof fileChoiceSchema> =>
    v.is(fileChoiceSchema, wire) &&
    (count === 'several' || wire.files.length <= 1) &&
    wire.files.every(file => checkIsAcceptedFile(file, accept));
  const pickStart = (values: readonly ControlValue[]): v.InferOutput<typeof fileChoiceSchema> => {
    const candidate = values.find(fits);
    if (candidate === undefined) {
      return {files: [], key: createReaderFileKey(), revision: 0};
    }
    if (Object.isFrozen(candidate.files)) {
      return candidate;
    }
    return {...candidate, files: Object.freeze([...candidate.files])};
  };
  const selected = signal(pickStart(starts));
  /** @sideEffect Retains a choice only while its owner can still consume it. */
  const read = (): File | readonly File[] | undefined => {
    const value = selected.get();
    if (readIsBodyOpen() && record.bodyValue === undefined) {
      record.bodyValue = value;
    }
    const files = value.files;
    return count === 'several' ? files : files[0];
  };
  const handle: FileSignal = {
    get: () => {
      const chosen = read();
      if (chosen === undefined || (Array.isArray(chosen) && chosen.length === 0)) {
        throw new Error(
          `This cell reads ${options.label ?? 'a file input'}, which has no file yet. Check \`isEmpty\` first for a fallback.`
        );
      }
      return chosen;
    },
    get isEmpty() {
      const chosen = read();
      return chosen === undefined || (Array.isArray(chosen) && chosen.length === 0);
    }
  };
  registerSignal(handle);
  fileValues.set(handle, read);
  const record: ControlRecord = {
    kind: 'file',
    id,
    label: options.label,
    handle,
    describe: label => ({
      kind: 'file',
      id,
      label,
      accept,
      count,
      ...describeFileChoice(untrack(() => selected.get()))
    }),
    keep: () => untrack(() => selected.get()),
    watch: () => selected.get(),
    apply: wire => {
      const current = untrack(() => selected.get());
      if (!fits(wire) || wire.key !== current.key || wire.revision <= current.revision) {
        return false;
      }
      selected.set({...wire, files: Object.freeze([...wire.files])});
      return true;
    },
    restart: candidates => {
      const value = pickStart(candidates);
      selected.set(value);
    },
    tick: undefined
  };
  placer.add(record);
  return handle;
}

/**
 * Only the host's frames tick a clock, so it moves only while a reader can see it. `autoplay` waits
 * to be pressed when the reader asked for less motion.
 * @sideEffect Adds the clock's record to `placer`.
 */
function createClock(placer: ControlPlacer, options: PlayOptions): Clock {
  checkPlayOptions(options);
  const {duration, autoplay = false, label} = options;
  const clampSeconds = (seconds: number): number => Math.min(duration ?? Infinity, Math.max(0, seconds));
  const declaration: ControlDeclaration = {
    defaultValue: autoplay,
    accepts: wire => {
      const value = readClockValue(wire);
      return value !== undefined && (value.seconds ?? 0) <= (duration ?? Infinity);
    }
  };
  const {id, starts} = placer.claim('play', label, declaration);
  // A Worker has no media queries, so a native cell's clock there plays as asked.
  const isPlayingByDefault = autoplay && globalThis.matchMedia?.(REDUCED_MOTION_QUERY).matches !== true;
  const pickStart = (
    candidates: readonly ControlValue[]
  ): {readonly isPlaying: boolean; readonly seconds: number} => {
    const kept = candidates.map(readClockValue).find(value => value !== undefined);
    return {isPlaying: kept?.isPlaying ?? isPlayingByDefault, seconds: clampSeconds(kept?.seconds ?? 0)};
  };
  const first = pickStart(starts);
  const seconds = signal(first.seconds);
  const isPlaying = signal(first.isPlaying);
  const clock: Clock = {
    get: seconds.get,
    set: seconds.set,
    stop: () => {
      isPlaying.set(false);
      seconds.set(0);
    },
    pause: () => isPlaying.set(false)
  };
  registerSignal(clock);
  placer.add({
    kind: 'play',
    id,
    label,
    declaration,
    handle: clock,
    describe: shown => ({kind: 'play', id, label: shown, isPlaying: untrack(() => isPlaying.get())}),
    keep: () => untrack(() => ({isPlaying: isPlaying.get(), seconds: seconds.get()})),
    watch: () => describeClock(isPlaying.get(), seconds.get()),
    apply: wire => {
      const value = readClockValue(wire);
      if (value === undefined) {
        return false;
      }
      // Play on a clock that reached its end starts it again, as a video does.
      const isAtEnd = untrack(() => seconds.get()) === duration;
      const from = value.isPlaying && isAtEnd ? 0 : value.seconds;
      if (from !== undefined) {
        seconds.set(clampSeconds(from));
      }
      isPlaying.set(value.isPlaying);
      return true;
    },
    restart: candidates => {
      const next = pickStart(candidates);
      seconds.set(next.seconds);
      isPlaying.set(next.isPlaying);
    },
    tick: deltaMs => {
      if (untrack(() => isPlaying.get())) {
        advanceClock({seconds, isPlaying}, options, deltaMs);
      }
    }
  });
  return clock;
}

/**
 * What the host shows of a clock. A clock stopped at its start says so, so the host's own clock goes
 * back to zero too.
 */
function describeClock(isPlaying: boolean, seconds: number): ControlValue {
  if (isPlaying) {
    return {isPlaying};
  }
  return seconds === 0 ? {isPlaying, seconds} : {isPlaying};
}

/**
 * A signal whose every value, set by the control or by code, takes the spec's one form. Code that sets
 * an invalid value, such as an invalid `Date`, is told so as it sets it.
 * @sideEffect Registers the wrapper as a signal.
 */
function createNormalizedSignal<T>(initial: T, spec: StateSpec<T>): StateSignal<T> {
  const {normalize} = spec;
  const value = signal(normalize?.(initial) ?? initial, {equals: spec.equals});
  if (normalize === undefined) {
    return value;
  }
  const handle: StateSignal<T> = {get: value.get, set: next => value.set(normalize(next))};
  registerSignal(handle);
  return handle;
}

/** Wire values of declared defaults and fitted starts, without serializing files or chart picks. */
export function checkIsSameControlValue(
  first: ControlValue,
  second: ControlValue,
  kind?: ControlKind
): boolean {
  if (Array.isArray(first) && Array.isArray(second)) {
    if (kind === 'multiselect') {
      return (
        first.length === second.length && first.every(value => second.some(candidate => candidate === value))
      );
    }
    return first.length === second.length && first.every((value, index) => value === second[index]);
  }
  return first === second;
}

/** @sideEffect Moves the clock on, and stops it at its end unless it loops. */
function advanceClock(
  clock: {readonly seconds: StateSignal<number>; readonly isPlaying: StateSignal<boolean>},
  options: PlayOptions,
  deltaMs: number
): void {
  const {duration} = options;
  const next = untrack(() => clock.seconds.get()) + deltaMs / MILLISECONDS_PER_SECOND;
  if (duration === undefined || next < duration) {
    clock.seconds.set(next);
    return;
  }
  if (options.loop === true) {
    clock.seconds.set(next % duration);
    return;
  }
  clock.seconds.set(duration);
  clock.isPlaying.set(false);
}

function checkPlayOptions(options: PlayOptions): void {
  const {duration, loop = false, autoplay = false} = options;
  if (duration !== undefined && (!Number.isFinite(duration) || duration <= 0)) {
    throw new RangeError(`play's duration is a number of seconds above 0, and it is ${String(duration)}.`);
  }
  if (typeof loop !== 'boolean' || typeof autoplay !== 'boolean') {
    throw new TypeError("play's loop and autoplay are each true or false.");
  }
  checkText('play', 'label', options.label);
}

function readClockValue(
  value: ControlValue | undefined
): {readonly isPlaying: boolean; readonly seconds: number | undefined} | undefined {
  if (typeof value !== 'object' || Array.isArray(value) || !('isPlaying' in value)) {
    return undefined;
  }
  return {isPlaying: value.isPlaying, seconds: value.seconds};
}

function fitNumberPair(wire: ControlValue, fit: (input: number) => number): NumberPair | undefined {
  if (!Array.isArray(wire) || wire.length !== 2 || !wire.every(end => typeof end === 'number')) {
    return undefined;
  }
  return fitPair(wire as unknown as NumberPair, fit);
}

/** Each end fitted to the track, low then high. */
function fitPair(pair: NumberPair, fit: (input: number) => number): NumberPair {
  const [low, high] = pair.map(fit).toSorted((first, second) => first - second);
  return [low ?? Number.NaN, high ?? Number.NaN];
}

function fitDayPair(wire: ControlValue, fitDay: (day: string) => string): DayPair | undefined {
  if (
    !Array.isArray(wire) ||
    wire.length !== 2 ||
    !wire.every(day => typeof day === 'string' && checkIsIsoDay(day))
  ) {
    return undefined;
  }
  const [start, end] = (wire as readonly string[]).map(fitDay).toSorted();
  return [start ?? EARLIEST_DAY, end ?? LATEST_DAY];
}

function readDayPair(pair: readonly [Date, Date]): [string, string] {
  return [readDay('value', pair[0]), readDay('value', pair[1])];
}

function readDayBounds(options: DateOptions): {readonly min: string; readonly max: string} {
  const min = options.min === undefined ? EARLIEST_DAY : readDay('min', options.min);
  const max = options.max === undefined ? LATEST_DAY : readDay('max', options.max);
  if (min > max) {
    throw new RangeError(`date's min, ${min}, must not be after its max, ${max}.`);
  }
  return {min, max};
}

function describeBounds(options: DateOptions): {
  readonly min: string | undefined;
  readonly max: string | undefined;
} {
  return {
    min: options.min === undefined ? undefined : readDay('min', options.min),
    max: options.max === undefined ? undefined : readDay('max', options.max)
  };
}

function clampDay(day: string, bounds: {readonly min: string; readonly max: string}): string {
  if (day < bounds.min) {
    return bounds.min;
  }
  return day > bounds.max ? bounds.max : day;
}

function readBoundedDay(value: Day, bounds: {readonly min: string; readonly max: string}): string {
  const day = readDay('value', value);
  if (day < bounds.min) {
    throw new RangeError(`date's value, ${day}, is before its min, ${bounds.min}.`);
  }
  if (day > bounds.max) {
    throw new RangeError(`date's value, ${day}, is after its max, ${bounds.max}.`);
  }
  return day;
}

function checkSliderOptions(options: SliderOptions): void {
  const {min, max, value, scale} = options;
  checkFinite('slider', 'min', min);
  checkFinite('slider', 'max', max);
  checkSliderLook(options);
  if (min >= max) {
    throw new RangeError(`slider's min, ${min}, must be below its max, ${max}.`);
  }
  if (scale === 'log' && min <= 0) {
    throw new RangeError(`A log slider's min must be above 0, and it is ${min}.`);
  }
  if (typeof value === 'number') {
    checkInRange('slider', value, min, max);
    return;
  }
  checkSliderPair(value, min, max);
}

function checkSliderLook(options: SliderOptions): void {
  const {scale, reverse} = options;
  checkStep('slider', options.step);
  checkText('slider', 'unit', options.unit);
  checkText('slider', 'label', options.label);
  if (reverse !== undefined && typeof reverse !== 'boolean') {
    throw new TypeError(`slider's reverse is true or false, and it is ${String(reverse)}.`);
  }
  if (scale !== undefined && scale !== 'linear' && scale !== 'log') {
    throw new TypeError(`slider's scale is 'linear' or 'log', and it is ${String(scale)}.`);
  }
}

function checkSliderPair(value: unknown, min: number, max: number): void {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new TypeError('A slider with two thumbs takes a pair for its value, [low, high].');
  }
  const [low, high] = value as [unknown, unknown];
  checkInRange('slider', low, min, max);
  checkInRange('slider', high, min, max);
  if ((low as number) > (high as number)) {
    throw new RangeError(`slider's pair goes low then high, and ${String(low)} is above ${String(high)}.`);
  }
}

function checkFileOptions(options: FileOptions): void {
  const {accept = [], multiple = false} = options;
  checkText('file', 'label', options.label);
  if (!Array.isArray(accept)) {
    throw new TypeError("file's accept must be a list, such as ['.csv', 'image/*'].");
  }
  for (const type of accept) {
    if (typeof type !== 'string' || !(type.startsWith('.') || type.includes('/'))) {
      throw new TypeError(
        `file's accept takes extensions such as '.csv' or types such as 'image/*', and ${JSON.stringify(type)} is neither.`
      );
    }
    checkText('file', 'accept', type);
  }
  if (typeof multiple !== 'boolean') {
    throw new TypeError(`file's multiple must be true or false, and it is ${String(multiple)}.`);
  }
}

/** The host shows at most so many options, each short enough for a message. */
function checkOptions(control: string, options: ChoiceOptions<unknown>): void {
  checkText(control, 'label', options.label);
  if (!Array.isArray(options.options) || options.options.length === 0) {
    throw new TypeError(`${control} needs a list of options, such as ['a', 'b'].`);
  }
  if (options.options.length > MAX_OPTIONS) {
    throw new RangeError(
      `${control} offers at most ${MAX_OPTIONS} options, and this one has ${options.options.length}.`
    );
  }
  for (const option of options.options) {
    checkOption(control, option);
  }
}

/** An option is text, or an object of text with an icon the host draws. A number is neither. */
function checkOption(control: string, option: ChoiceOption): void {
  if (typeof option === 'string') {
    checkText(control, 'option', option);
    return;
  }
  if (typeof option !== 'object' || option === null) {
    throw new TypeError(`${control}'s option must be text, and it is ${JSON.stringify(option)}.`);
  }
  checkText(control, "option's value", option.value);
  checkText(control, "option's label", option.label);
  if (option.icon !== undefined && !ICON_NAMES.includes(option.icon as IconName)) {
    throw new RangeError(
      `${control}'s icon ${JSON.stringify(option.icon)} isn't one Typerion draws: ${ICON_NAMES.join(', ')}.`
    );
  }
}

function checkIsOption(control: string, options: readonly ChoiceOption[], value: string): void {
  const values = options.map(readOptionValue);
  if (!values.includes(value)) {
    throw new RangeError(
      `${control}'s value, ${JSON.stringify(value)}, isn't one of its options: ${values.map(item => JSON.stringify(item)).join(', ')}.`
    );
  }
}

/** Text the host shows beside a control must fit a message. */
function checkText(control: string, name: string, text: unknown): void {
  if (text === undefined) {
    return;
  }
  if (typeof text !== 'string') {
    throw new TypeError(`${control}'s ${name} must be text, and it is ${JSON.stringify(text)}.`);
  }
  if (text.length > MAX_CONTROL_LABEL_LENGTH) {
    throw new RangeError(`${control}'s ${name} holds at most ${MAX_CONTROL_LABEL_LENGTH} characters.`);
  }
}

function checkStep(control: string, step: unknown): void {
  if (step !== undefined && (typeof step !== 'number' || !Number.isFinite(step) || step <= 0)) {
    throw new RangeError(`${control}'s step must be a number above 0, and it is ${JSON.stringify(step)}.`);
  }
}

function checkOptionalFinite(control: string, name: string, value: unknown): void {
  if (value !== undefined) {
    checkFinite(control, name, value);
  }
}

function checkFinite(control: string, name: string, value: unknown): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${control}'s ${name} must be a number, and it is ${String(value)}.`);
  }
}

function checkInRange(control: string, value: unknown, min: number, max: number): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${control}'s value must be a number, and it is ${String(value)}.`);
  }
  if (value < min || value > max) {
    throw new RangeError(`${control}'s value, ${value}, is outside its range, ${min} to ${max}.`);
  }
}

function readOptionValue(option: ChoiceOption): string {
  return typeof option === 'string' ? option : option.value;
}

function describeOption(option: ChoiceOption): {
  readonly value: string;
  readonly label: string;
  readonly icon: IconName | undefined;
} {
  if (typeof option === 'string') {
    return {value: option, label: option, icon: undefined};
  }
  return {value: option.value, label: option.label, icon: option.icon as IconName | undefined};
}

function checkIsSamePair(first: NumberPair, second: NumberPair): boolean {
  return first[0] === second[0] && first[1] === second[1];
}

function checkIsSameList(first: readonly string[], second: readonly string[]): boolean {
  return first.length === second.length && first.every((item, index) => item === second[index]);
}
