/*
 * How a date picker writes a day, a range of days, or a date and time, shared by the field the server
 * renders and the picker that wakes in its place, so the two show the same text.
 */

/*
 * Types.
 */

/** A piece of a written date: a part the keyboard steps through, or the separator between two. */
export type DatePart = {
  readonly type: 'month' | 'day' | 'year' | 'hour' | 'minute' | 'dayPeriod' | 'literal';
  readonly text: string;
};

/*
 * Constants.
 */

/** A day as React Aria's field writes it in the locale: numeric parts, in the locale's order. */
const DAY_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  timeZone: 'UTC'
};

/** A date and time as React Aria's field writes it to the minute, on the locale's clock. */
const DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC'
};

const LEFT_TO_RIGHT_ISOLATE = '\u2066';

const POP_DIRECTIONAL_ISOLATE = '\u2069';

/** The no-break spaces an engine may write between a date's parts. */
const UNICODE_SPACES = /[\u00a0\u202f]/g;

const PART_TYPES: ReadonlySet<string> = new Set([
  'month',
  'day',
  'year',
  'hour',
  'minute',
  'dayPeriod',
  'literal'
]);

/*
 * Helpers.
 */

/** An ISO day, `2026-10-26`, as the parts the field shows in `en-US`: `10`, `/`, `26`, `/`, `2026`. */
export function computeDateParts(day: string, locale: string): readonly DatePart[] {
  return readParts(new Intl.DateTimeFormat(locale, DAY_OPTIONS), new Date(`${day}T00:00:00Z`));
}

/**
 * A time on the clock, `2026-10-29T09:00`, as the parts the field shows: `10/29/2026, 9:00 AM` in
 * `en-US`. The clock reading is written as it stands, whatever the zone, since the field shows the clock.
 */
export function computeDateTimeParts(wallClock: string, locale: string): readonly DatePart[] {
  // React Aria isolates the hour and minute between U+2066 and U+2069, each a part of its own, so the
  // time reads left to right in any script. The resting field writes the same marks, so its text
  // matches the picker's, and a narrow field breaks before the opening mark to start the time on a line
  // of its own.
  return readParts(new Intl.DateTimeFormat(locale, DATE_TIME_OPTIONS), new Date(`${wallClock}:00Z`)).flatMap(
    (part): readonly DatePart[] => {
      if (part.type === 'hour') {
        return [{type: 'literal', text: LEFT_TO_RIGHT_ISOLATE}, part];
      }
      if (part.type === 'minute') {
        return [part, {type: 'literal', text: POP_DIRECTIONAL_ISOLATE}];
      }
      return [part];
    }
  );
}

/** A zone as the field names it beside the clock: its city, `Europe/London` as `London`. */
export function formatZoneName(timeZone: string): string {
  return (timeZone.split('/').at(-1) ?? timeZone).replaceAll('_', ' ');
}

/**
 * A date's parts, each separator's spaces plain. Engines' ICU builds differ on the space before AM,
 * a narrow no-break space in one and a plain space in another, so the server and the browser would
 * write different text and the page would fail to hydrate.
 */
function readParts(format: Intl.DateTimeFormat, date: Date): readonly DatePart[] {
  return format
    .formatToParts(date)
    .flatMap(part =>
      PART_TYPES.has(part.type)
        ? [{type: part.type as DatePart['type'], text: part.value.replace(UNICODE_SPACES, ' ')}]
        : []
    );
}
