/*
 * Types.
 */

/** A calendar day, distinct from a timestamp whose clock happens to read midnight. */
export type CalendarDate = Date & {readonly __typerionCalendarDate: true};

/*
 * Constants.
 */

export const CALENDAR_DATE_TYPE = '(Date&Readonly<{__typerionCalendarDate:true}>)';
export const CLOCK_TIME_TYPE = 'Readonly<{__typerionTime:string}>';

/*
 * Helpers.
 */

/**
 * Keeps calendar identity separate from an instant that happens to fall at midnight.
 * @sideEffect Marks the newly owned `date`.
 */
export function markCalendarDate(date: Date): CalendarDate {
  Object.defineProperty(date, '__typerionCalendarDate', {value: true});
  return date as CalendarDate;
}

export function isCalendarDate(value: unknown): value is CalendarDate {
  return (
    value instanceof Date && Object.getOwnPropertyDescriptor(value, '__typerionCalendarDate')?.value === true
  );
}

export function isClockTime(value: unknown): value is {readonly __typerionTime: string} {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Object.getOwnPropertyDescriptor(value, '__typerionTime')?.value === 'string' &&
    Object.keys(value).length === 1
  );
}
