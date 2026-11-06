/*
 * A date is a `Date` at midnight UTC, as a data cell's dates and a query's are, so a picked day
 * compares with a day in the data directly.
 */

import {registerSignal, signal} from '#/sandbox/signals.ts';
import type {Signal, StateSignal} from '#/sandbox/signals.ts';

/*
 * Types.
 */

type SliderOptions = {
  readonly min: number;
  readonly max: number;
  readonly value: number | readonly [number, number];
  readonly scale?: 'linear' | 'log';
  readonly reverse?: boolean;
};

type NumberOptions = {readonly value: number; readonly min?: number; readonly max?: number};

type TextOptions = {readonly value: string; readonly lines?: number};

type Day = Date | string;

type DateOptions = {readonly value: Day | readonly [Day, Day]; readonly min?: Day; readonly max?: Day};

type DateTimeOptions = {readonly value: Date | string; readonly timeZone?: string};

type FileOptions = {
  readonly accept?: readonly string[];
  readonly multiple?: boolean;
  readonly label?: string;
};

type PlayOptions = {readonly duration?: number; readonly loop?: boolean; readonly autoplay?: boolean};

type ChoiceOption = string | {readonly value: string; readonly label: string; readonly icon?: string};

type ChoiceOptions<T> = {readonly options: readonly ChoiceOption[]; readonly value: T};

type Clock = StateSignal<number> & {readonly stop: () => void; readonly pause: () => void};

type FileSignal = Signal<never> & {readonly isEmpty: boolean};

type ControlApi = {
  readonly slider: (options: SliderOptions) => StateSignal<number> | StateSignal<readonly [number, number]>;
  readonly number: (options: NumberOptions) => StateSignal<number>;
  readonly text: (options: TextOptions) => StateSignal<string>;
  readonly date: (options: DateOptions) => StateSignal<Date> | StateSignal<readonly [Date, Date]>;
  readonly datetime: (options: DateTimeOptions) => StateSignal<Date>;
  readonly color: (options: {readonly value: string}) => StateSignal<string>;
  readonly file: (options?: FileOptions) => FileSignal;
  readonly play: (options?: PlayOptions) => Clock;
  readonly choice: (options: ChoiceOptions<string>) => StateSignal<string>;
  readonly multiselect: (options: ChoiceOptions<readonly string[]>) => StateSignal<readonly string[]>;
  readonly toggle: (options: {readonly value: boolean}) => StateSignal<boolean>;
  readonly button: (options: {readonly label: string}) => Signal<number>;
};

/*
 * Constants.
 */

const ISO_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const ISO_DAY_LENGTH = 10;

/** A time on the clock, to the minute: `2026-10-29T09:00`. */
const WALL_CLOCK_PATTERN = /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})$/;

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** Bounds no day passes, so a date with no `min` or `max` is checked as one with both. */
const EARLIEST_DAY = '0000-01-01';

const LATEST_DAY = '9999-12-31';

const MILLISECONDS_PER_DAY = 86_400_000;

const MILLISECONDS_PER_MINUTE = 60_000;

const HOURS_PER_DAY = 24;

const MINUTES_PER_HOUR = 60;

/** The host draws the controls, so here each one holds the author's default until the host moves it. */
export const CONTROLS = {
  slider: options => {
    checkSliderOptions(options);
    const {value} = options;
    if (typeof value === 'number') {
      return signal(value);
    }
    return signal<readonly [number, number]>([value[0], value[1]], {equals: checkIsSamePair});
  },
  number: options => {
    const {min = -Infinity, max = Infinity, value} = options;
    if (min >= max) {
      throw new RangeError(`number's min, ${min}, must be below its max, ${max}.`);
    }
    checkInRange('number', value, min, max);
    return signal(value);
  },
  text: options => {
    if (typeof options.value !== 'string') {
      throw new TypeError(`text's value must be text, and it is ${String(options.value)}.`);
    }
    const {lines = 1} = options;
    if (!Number.isInteger(lines) || lines < 1) {
      throw new RangeError(`text's lines must be a whole number of 1 or more, and it is ${lines}.`);
    }
    return signal(options.value);
  },
  date: options => {
    const {value} = options;
    if (!Array.isArray(value)) {
      return signal(toDate(readBoundedDay(value as Day, options)), {equals: checkIsSameDay});
    }
    if (value.length !== 2) {
      throw new TypeError("A date range takes a pair for its value, ['2026-10-26', '2026-11-01'].");
    }
    const start = readBoundedDay(value[0] as Day, options);
    const end = readBoundedDay(value[1] as Day, options);
    if (start > end) {
      throw new RangeError(`date's pair goes start then end, and ${start} is after ${end}.`);
    }
    return signal<readonly [Date, Date]>([toDate(start), toDate(end)], {
      equals: (first, second) => checkIsSameDay(first[0], second[0]) && checkIsSameDay(first[1], second[1])
    });
  },
  datetime: options => {
    const timeZone = options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!checkIsTimeZone(timeZone)) {
      throw new RangeError(`datetime's timeZone, ${timeZone}, isn't a zone such as 'Europe/London'.`);
    }
    return signal(toInstant(readWallClock(options.value, timeZone), timeZone), {equals: checkIsSameMinute});
  },
  color: options => {
    if (typeof options.value !== 'string' || !HEX_COLOR_PATTERN.test(options.value)) {
      throw new TypeError(
        `color's value must be six hex digits, such as '#4682b4', and it is ${String(options.value)}.`
      );
    }
    return signal(options.value.toLowerCase());
  },
  file: (options = {}) => {
    checkFileOptions(options);
    const message =
      options.label === undefined
        ? 'This cell reads a file input that has no file yet. Check `isEmpty` first for a fallback.'
        : `This cell reads ${options.label}, which has no file yet. Check \`isEmpty\` first for a fallback.`;
    const handle: FileSignal = {
      get: () => {
        throw new Error(message);
      },
      isEmpty: true
    };
    registerSignal(handle);
    return handle;
  },
  play: (options = {}) => {
    const {duration} = options;
    if (duration !== undefined && (!Number.isFinite(duration) || duration <= 0)) {
      throw new RangeError(`play's duration is a number of seconds above 0, and it is ${String(duration)}.`);
    }
    const seconds = signal(0);
    // Only the host's frames tick a clock, so pausing one that hasn't started changes nothing.
    const clock: Clock = {...seconds, stop: () => seconds.set(0), pause: () => undefined};
    registerSignal(clock);
    return clock;
  },
  choice: options => {
    checkIsOption('choice', options.options, options.value);
    return signal(options.value);
  },
  multiselect: options => {
    if (!Array.isArray(options.value)) {
      throw new TypeError("multiselect's value is a list of the options it starts with, such as ['a'].");
    }
    for (const picked of options.value) {
      checkIsOption('multiselect', options.options, picked);
    }
    const order = options.options.map(readOptionValue);
    const picks = order.filter(value => options.value.includes(value));
    return signal<readonly string[]>(picks, {equals: checkIsSameList});
  },
  toggle: options => {
    if (typeof options.value !== 'boolean') {
      throw new TypeError(`toggle's value is true or false, and it is ${String(options.value)}.`);
    }
    return signal(options.value);
  },
  button: options => {
    if (typeof options.label !== 'string' || options.label === '') {
      throw new TypeError('A button needs a label, the words on it.');
    }
    return signal(0);
  }
} satisfies ControlApi;

/*
 * Helpers.
 */

/** A time the clock skips, as when summer time starts, moves on by the gap. */
export function toInstant(wallClock: string, timeZone: string): Date {
  const asUtc = Date.parse(`${wallClock}:00Z`);
  // The zone's offsets a day either side, between which it changes at most once. A time the clock
  // shows twice, as when summer time ends, is its earlier instant, as Python's `fold=0` and Temporal
  // read it. One the clock skips reads with the offset before the gap, which moves it on by the gap.
  const offsetBefore = computeOffsetMs(new Date(asUtc - MILLISECONDS_PER_DAY), timeZone);
  const offsetAfter = computeOffsetMs(new Date(asUtc + MILLISECONDS_PER_DAY), timeZone);
  const valid = [asUtc - offsetBefore, asUtc - offsetAfter].filter(
    instant => formatWallClock(new Date(instant), timeZone) === wallClock
  );
  return new Date(valid.length === 0 ? asUtc - offsetBefore : Math.min(...valid));
}

/**
 * A `Date` at midnight UTC is a day, as every language's dates are, so it keeps that day in any zone.
 * Another `Date`, such as `new Date()`, falls on the day the reader's own calendar shows.
 * @throws When the value is neither.
 */
export function readDay(name: string, value: Date | string): string {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    if (value.getTime() % MILLISECONDS_PER_DAY === 0) {
      return value.toISOString().slice(0, ISO_DAY_LENGTH);
    }
    const readerZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return formatWallClock(value, readerZone).slice(0, ISO_DAY_LENGTH);
  }
  if (typeof value === 'string' && checkIsIsoDay(value)) {
    return value;
  }
  throw new TypeError(`date's ${name} must be a date, such as '2026-10-29', and it is ${String(value)}.`);
}

function checkSliderOptions(options: SliderOptions): void {
  const {min, max, value, scale, reverse} = options;
  checkFinite('slider', 'min', min);
  checkFinite('slider', 'max', max);
  if (reverse !== undefined && typeof reverse !== 'boolean') {
    throw new TypeError(`slider's reverse is true or false, and it is ${String(reverse)}.`);
  }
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
  if (!Array.isArray(accept)) {
    throw new TypeError("file's accept must be a list, such as ['.csv', 'image/*'].");
  }
  for (const type of accept) {
    if (typeof type !== 'string' || !(type.startsWith('.') || type.includes('/'))) {
      throw new TypeError(
        `file's accept takes extensions such as '.csv' or types such as 'image/*', and ${JSON.stringify(type)} is neither.`
      );
    }
  }
  if (typeof multiple !== 'boolean') {
    throw new TypeError(`file's multiple must be true or false, and it is ${String(multiple)}.`);
  }
}

function readBoundedDay(value: Day, options: DateOptions): string {
  const day = readDay('value', value);
  const min = options.min === undefined ? EARLIEST_DAY : readDay('min', options.min);
  const max = options.max === undefined ? LATEST_DAY : readDay('max', options.max);
  if (min > max) {
    throw new RangeError(`date's min, ${min}, must not be after its max, ${max}.`);
  }
  if (day < min) {
    throw new RangeError(`date's value, ${day}, is before its min, ${min}.`);
  }
  if (day > max) {
    throw new RangeError(`date's value, ${day}, is after its max, ${max}.`);
  }
  return day;
}

/** A `Date` is read to the minute on the zone's clock, since the control picks to the minute. */
function readWallClock(value: Date | string, timeZone: string): string {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return formatWallClock(value, timeZone);
  }
  if (typeof value === 'string' && checkIsWallClock(value)) {
    return value;
  }
  throw new TypeError(
    `datetime's value must be a time, such as '2026-10-29T09:00', and it is ${String(value)}.`
  );
}

function checkIsWallClock(text: string): boolean {
  const match = WALL_CLOCK_PATTERN.exec(text);
  if (match === null) {
    return false;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return checkIsIsoDay(text.slice(0, ISO_DAY_LENGTH)) && hour < HOURS_PER_DAY && minute < MINUTES_PER_HOUR;
}

function checkIsIsoDay(text: string): boolean {
  return ISO_DAY_PATTERN.test(text) && toDate(text).toISOString().slice(0, ISO_DAY_LENGTH) === text;
}

function toDate(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1));
}

function formatWallClock(instant: Date, timeZone: string): string {
  const parts = readZoneParts(instant, timeZone);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function computeOffsetMs(instant: Date, timeZone: string): number {
  const parts = readZoneParts(instant, timeZone);
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

function readZoneParts(instant: Date, timeZone: string): Readonly<Record<string, string>> {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  return Object.fromEntries(format.formatToParts(instant).map(part => [part.type, part.value]));
}

function checkIsTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', {timeZone});
    return true;
  } catch {
    return false;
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

function checkIsOption(control: string, options: readonly ChoiceOption[], value: string): void {
  if (!Array.isArray(options) || options.length === 0) {
    throw new TypeError(`${control} needs a list of options, such as ['a', 'b'].`);
  }
  const values = options.map(readOptionValue);
  if (!values.includes(value)) {
    throw new RangeError(
      `${control}'s value, ${JSON.stringify(value)}, isn't one of its options: ${values.map(item => JSON.stringify(item)).join(', ')}.`
    );
  }
}

function readOptionValue(option: ChoiceOption): string {
  return typeof option === 'string' ? option : option.value;
}

function checkIsSamePair(first: readonly [number, number], second: readonly [number, number]): boolean {
  return first[0] === second[0] && first[1] === second[1];
}

function checkIsSameList(first: readonly string[], second: readonly string[]): boolean {
  return first.length === second.length && first.every((item, index) => item === second[index]);
}

function checkIsSameDay(first: Date, second: Date): boolean {
  return (
    Math.floor(first.getTime() / MILLISECONDS_PER_DAY) === Math.floor(second.getTime() / MILLISECONDS_PER_DAY)
  );
}

function checkIsSameMinute(first: Date, second: Date): boolean {
  return (
    Math.floor(first.getTime() / MILLISECONDS_PER_MINUTE) ===
    Math.floor(second.getTime() / MILLISECONDS_PER_MINUTE)
  );
}
