import type {NotebookVersion} from '#/types/host.ts';

/*
 * Types.
 */

export type HistoryDates = {
  readonly clockSamples: readonly string[];
  readonly row: (instant: number) => {
    readonly age: string;
    readonly clock: string;
    readonly exact: string;
    readonly datetime: string;
  };
  readonly groups: (versions: readonly NotebookVersion[]) => readonly {
    readonly key: number;
    readonly label: string;
    readonly versions: readonly NotebookVersion[];
  }[];
};

/*
 * Constants.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const HOURS_PER_DAY = 24;
const DAY_MS = HOURS_PER_DAY * HOUR_MS;
const RECENT_DAYS = 7;

/*
 * Helpers.
 */

/** Freezes localized dates for one visit, using calendar days across daylight-saving changes. */
export function createHistoryDates(now: number, locale?: string, timeZone?: string): HistoryDates {
  const relative = new Intl.RelativeTimeFormat(locale, {numeric: 'auto'});
  const day = new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeZone});
  const clock = new Intl.DateTimeFormat(locale, {hour: 'numeric', minute: '2-digit', timeZone});
  const exact = new Intl.DateTimeFormat(locale, {dateStyle: 'full', timeStyle: 'long', timeZone});
  const calendar = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    calendar: 'gregory',
    numberingSystem: 'latn',
    timeZone
  });
  const readDay = (instant: number): number => {
    const parts = calendar.formatToParts(instant);
    const read = (type: Intl.DateTimeFormatPartTypes): number =>
      Number(parts.find(part => part.type === type)!.value);
    return Date.UTC(read('year'), read('month') - 1, read('day')) / DAY_MS;
  };
  const readAge = (instant: number): string => {
    const days = readDay(now) - readDay(instant);
    const age = Math.max(0, now - instant);
    if (days === 0 && age < HOUR_MS) {
      return relative.format(-Math.floor(age / MINUTE_MS), 'minute');
    }
    if (days === 0) {
      return relative.format(-Math.floor(age / HOUR_MS), 'hour');
    }
    if (days > 0 && days < RECENT_DAYS) {
      return relative.format(-days, 'day');
    }
    return day.format(instant);
  };
  return {
    clockSamples: Array.from({length: HOURS_PER_DAY}, (_, hour) => clock.format(now + hour * HOUR_MS)),
    row: (instant: number) => ({
      age: capitalizeHistoryLabel(readAge(instant), locale),
      clock: clock.format(instant),
      exact: exact.format(instant),
      datetime: new Date(instant).toISOString()
    }),
    groups: (versions: readonly NotebookVersion[]) =>
      versions.toReversed().reduce<
        {
          readonly key: number;
          readonly label: string;
          readonly versions: readonly NotebookVersion[];
        }[]
      >((groups, version) => {
        const key = readDay(version.capturedAt);
        const previous = groups.at(-1);
        if (previous?.key === key) {
          return [...groups.slice(0, -1), {...previous, versions: [...previous.versions, version]}];
        }
        const days = readDay(now) - key;
        const label =
          days === 0 || days === 1 ? relative.format(-days, 'day') : day.format(version.capturedAt);
        return [...groups, {key, label: capitalizeHistoryLabel(label, locale), versions: [version]}];
      }, [])
  };
}

/** Sentence-cases a History label's first grapheme using its formatter's locale. */
export function capitalizeHistoryLabel(text: string, locale?: string): string {
  const first = new Intl.Segmenter(locale, {granularity: 'grapheme'}).segment(text)[Symbol.iterator]().next()
    .value?.segment;
  return first === undefined ? text : first.toLocaleUpperCase(locale) + text.slice(first.length);
}
