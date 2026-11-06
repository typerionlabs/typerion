/*
 * The server writes days, times and numbers in `en-US`, since it can't know the reader's locale. Until
 * the page rewrites them in the reader's, text the server wrote carries `data-locale="en-US"`, and a head
 * script marks `<html>` with `data-locale-pending` when the reader writes otherwise, so that text keeps
 * its box but doesn't show. A reader never sees a day in the wrong order, and nothing moves when the
 * right one arrives.
 */

import {SERVER_LOCALE} from '#/numberText.ts';

/*
 * Constants.
 */

/** On `<html>` while the reader's locale writes differently from the server's. */
export const LOCALE_PENDING_ATTRIBUTE = 'data-locale-pending';

/**
 * The script for the page's `<head>`. It's inline so it runs before the first paint. It carries
 * `markLocalePending` as source, so the page and the script compare the same sample.
 */
export const LOCALE_PENDING_SCRIPT = `(${markLocalePending.toString()})(${JSON.stringify(SERVER_LOCALE)}, navigator.language, document.documentElement, ${JSON.stringify(LOCALE_PENDING_ATTRIBUTE)});`;

/*
 * Helpers.
 */

/**
 * Marks `root` with `attribute` when `readerLocale` writes a sample day, time and number unlike
 * `serverLocale`. Self-contained, since the head script runs it as source.
 * @sideEffect Sets an attribute on `root`.
 */
export function markLocalePending(
  serverLocale: string,
  readerLocale: string,
  root: Element,
  attribute: string
): void {
  const writeSample = (locale: string): string => {
    const instant = new Date(Date.UTC(2026, 9, 31, 9, 5));
    const day = new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      timeZone: 'UTC'
    });
    const time = new Intl.DateTimeFormat(locale, {hour: 'numeric', minute: '2-digit', timeZone: 'UTC'});
    return `${day.format(instant)} ${time.format(instant)} ${new Intl.NumberFormat(locale).format(12_345.6)}`;
  };
  try {
    if (writeSample(readerLocale) !== writeSample(serverLocale)) {
      root.setAttribute(attribute, '');
    }
  } catch {
    // A tag `Intl` refuses leaves the page as the server wrote it, which is the best it can show.
  }
}
