/*
 * Days and times on a zone's clock. A day is a `Date` at midnight UTC, as a data cell's dates are, so
 * a picked day compares with a day in the data directly. Any other `Date` falls on the day the
 * reader's own calendar shows, which `toDay` turns into that midnight UTC.
 */

import {markCalendarDate} from '@typerionlabs/format/temporal';
import type {CalendarDate} from '@typerionlabs/format/temporal';

/*
 * Constants.
 */

const ISO_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const ISO_DAY_LENGTH = 10;

const WALL_CLOCK_PATTERN = /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})$/;

/** A zone as the IANA database names one, such as `America/New_York`, `UTC` or `Etc/GMT+5`. */
const IANA_ZONE_PATTERN = /^[A-Za-z][A-Za-z_]*(?:\/[A-Za-z0-9_+-]+)*$/;

const MILLISECONDS_PER_DAY = 86_400_000;

const MILLISECONDS_PER_MINUTE = 60_000;

const HOURS_PER_DAY = 24;

const MINUTES_PER_HOUR = 60;

const YEAR_DIGITS = 4;

const LATEST_YEAR = 9999;

/** A leap year, so 29 February holds until the real year is set. */
const ANY_LEAP_YEAR = 2000;

/*
 * Helpers.
 */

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
 * The ISO day `value` falls on: a midnight UTC is that day, and any other `Date` is the day the
 * reader's calendar, in `readerZone`, shows.
 * @throws When the value is neither a valid `Date` nor an ISO day.
 */
export function readDay(name: string, value: Date | string, readerZone = readReaderZone()): string {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    if (value.getTime() % MILLISECONDS_PER_DAY === 0) {
      checkYear(value.getUTCFullYear());
      return value.toISOString().slice(0, ISO_DAY_LENGTH);
    }
    return formatWallClock(value, readerZone).slice(0, ISO_DAY_LENGTH);
  }
  if (typeof value === 'string' && checkIsIsoDay(value)) {
    return value;
  }
  throw new TypeError(`date's ${name} must be a date, such as '2026-10-29', and it is ${String(value)}.`);
}

export function readWallClock(value: Date | string, timeZone: string): string {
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

export function checkIsWallClock(text: string): boolean {
  const match = WALL_CLOCK_PATTERN.exec(text);
  if (match === null) {
    return false;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return checkIsIsoDay(text.slice(0, ISO_DAY_LENGTH)) && hour < HOURS_PER_DAY && minute < MINUTES_PER_HOUR;
}

export function checkIsIsoDay(text: string): boolean {
  return ISO_DAY_PATTERN.test(text) && toDate(text).toISOString().slice(0, ISO_DAY_LENGTH) === text;
}

export function toDate(day: string): CalendarDate {
  const [year, month, date] = day.split('-').map(Number);
  return markCalendarDate(computeUtc([year ?? 0, (month ?? 1) - 1, date ?? 1, 0, 0, 0]));
}

/** The midnight UTC of the day `value` falls on, so a day reads and compares the same everywhere. */
export function toDay(value: Date, readerZone = readReaderZone()): Date {
  return toDate(readDay('value', value, readerZone));
}

export function formatWallClock(instant: Date, timeZone: string): string {
  const parts = readZoneParts(instant, timeZone);
  checkYear(Number(parts.year));
  const year = (parts.year ?? '').padStart(YEAR_DIGITS, '0');
  return `${year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function computeOffsetMs(instant: Date, timeZone: string): number {
  const parts = readZoneParts(instant, timeZone);
  const asUtc = computeUtc([
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  ]).getTime();
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The year is the astronomical one, so 1 BC reads as year 0, as an ISO date writes it. */
function readZoneParts(instant: Date, timeZone: string): Readonly<Record<string, string>> {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    era: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const parts: Readonly<Record<string, string>> = Object.fromEntries(
    format.formatToParts(instant).map(part => [part.type, part.value])
  );
  const year = parts.era === 'BC' ? 1 - Number(parts.year) : Number(parts.year);
  return {...parts, year: String(year)};
}

export function checkIsTimeZone(timeZone: string): boolean {
  // A browser also takes an offset, such as `+05:00`, which is no zone a reader's calendar names.
  if (!IANA_ZONE_PATTERN.test(timeZone)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', {timeZone});
    return true;
  } catch {
    return false;
  }
}

/** By `readDay`, so two `Date`s are one day exactly when they read as one. */
export function checkIsSameDay(first: Date, second: Date): boolean {
  return readDay('value', first) === readDay('value', second);
}

export function checkIsSameMinute(first: Date, second: Date): boolean {
  return (
    Math.floor(first.getTime() / MILLISECONDS_PER_MINUTE) ===
    Math.floor(second.getTime() / MILLISECONDS_PER_MINUTE)
  );
}

function readReaderZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** `Date.UTC` reads a year below 100 as one in the 1900s, so the year is set on its own. */
function computeUtc(parts: readonly [number, number, number, number, number, number]): Date {
  const [year, month, date, hour, minute, second] = parts;
  const instant = new Date(Date.UTC(ANY_LEAP_YEAR, month, date, hour, minute, second));
  instant.setUTCFullYear(year, month, date);
  return instant;
}

/**
 * An ISO day writes a year in four digits, so a `Date` outside them has no day a control can show.
 * @throws For a year outside 0 to 9999.
 */
function checkYear(year: number): void {
  if (!Number.isInteger(year) || year < 0 || year > LATEST_YEAR) {
    throw new RangeError(`A date holds a year from 0 to ${LATEST_YEAR}, and this one is in ${year}.`);
  }
}
