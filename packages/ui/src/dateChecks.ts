/*
 * What a date picker accepts from its author, checked before it draws, so a day that doesn't exist, a
 * min past its max or a zone no browser knows fails with its reason rather than a field that misleads.
 */

import {parseDateTime, toCalendarDateTime, toZoned} from '@internationalized/date';

/*
 * Constants.
 */

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A time on the clock, to the minute. */
const WALL_CLOCK = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;

const HOURS_IN_DAY = 24;

const MINUTES_IN_HOUR = 60;

/*
 * Helpers.
 */

/** Throws unless `day` is a day on the calendar, written as an ISO day. */
export function assertDay(label: string, day: string): void {
  if (!checkIsDay(day)) {
    throw new Error(`The date "${label}" needs a real ISO day, such as 2026-10-26, not "${day}".`);
  }
}

/** Throws unless `wallClock` is a real time to the minute, `2026-10-29T09:00`. */
export function assertWallClock(label: string, wallClock: string): void {
  const match = WALL_CLOCK.exec(wallClock);
  const isReal =
    match !== null &&
    checkIsDay(match[1] ?? '') &&
    Number(match[2]) < HOURS_IN_DAY &&
    Number(match[3]) < MINUTES_IN_HOUR;
  if (!isReal) {
    throw new Error(
      `The date and time "${label}" needs a real time to the minute, such as 2026-10-29T09:00, not "${wallClock}".`
    );
  }
}

/** Throws unless `min` and `max`, each optional, are ISO days with `min` no later than `max`. */
export function assertBounds(label: string, min: string | undefined, max: string | undefined): void {
  for (const bound of [min, max]) {
    if (bound !== undefined) {
      assertDay(label, bound);
    }
  }
  if (min !== undefined && max !== undefined && min > max) {
    throw new Error(`The date "${label}" has its min, ${min}, after its max, ${max}.`);
  }
}

/** Throws unless a range's `end` is no earlier than its `start`, both ISO days. */
export function assertRangeOrder(label: string, [start, end]: readonly [string, string]): void {
  if (start > end) {
    throw new Error(`The dates "${label}" end, ${end}, before they start, ${start}.`);
  }
}

/**
 * Throws unless `timeZone` names a zone the browser knows, and `wallClock` happens in it. A time the
 * clocks skip as they spring forward never happens there, so the author learns of it rather than the
 * reader seeing a different time.
 */
export function assertZonedClock(label: string, wallClock: string, timeZone: string): void {
  try {
    new Intl.DateTimeFormat('en-US', {timeZone});
  } catch {
    throw new Error(
      `The date and time "${label}" names "${timeZone}", which is no IANA time zone, such as Europe/London.`
    );
  }
  const local = parseDateTime(wallClock);
  if (toCalendarDateTime(toZoned(local, timeZone)).compare(local) !== 0) {
    throw new Error(
      `The date and time "${label}" is ${wallClock}, which never happens in ${timeZone}: its clocks skip it.`
    );
  }
}

/** Whether `day` is an ISO day that is on the calendar, so neither `2026-02-30` nor month 13. */
function checkIsDay(day: string): boolean {
  const match = ISO_DAY.exec(day);
  if (match === null) {
    return false;
  }
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // Set by its parts, since `Date.UTC` reads a year under 100 as one in the 1900s.
  const real = new Date(0);
  real.setUTCFullYear(year, month - 1, date);
  return real.getUTCFullYear() === year && real.getUTCMonth() === month - 1 && real.getUTCDate() === date;
}
