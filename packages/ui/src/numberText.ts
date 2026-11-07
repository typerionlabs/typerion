/*
 * How a control writes the number it holds, and reads back the one a reader types, in the reader's
 * locale. A value never changes with the locale, only the text it is shown as.
 */

import {readLatinDigits, readNumberSymbols} from '@typerionlabs/format/numbers';

/*
 * Constants.
 */

/** The locale a server writes in, since it can't know the reader's. React Aria's matches it. */
export const SERVER_LOCALE = 'en-US';

/** Spaces a locale may group digits with, which a reader may type as a plain space. */
const GROUP_SPACES = /[\s\u00A0\u202F]/g;

/** A minus as a typographic dash, which a reader may paste. */
const TYPOGRAPHIC_MINUS = /^[\u2212\u2013]/;

/** The direction marks a right-to-left locale writes around a sign, which carry no value. */
const DIRECTION_MARKS = /[\u061C\u200E\u200F]/g;

/** Units written hard against their number, as `45°` is, rather than after a space. */
const ANGLE_UNITS: ReadonlySet<string> = new Set(['°', '′', '″']);

/*
 * Helpers.
 */

/**
 * A control's number as a reader edits it: every digit, ungrouped, in the locale's decimal mark, and in
 * JavaScript's own exponent when huge or tiny, which reads back as the same value.
 */
export function formatControlInput(value: number, locale: string): string {
  return String(value).replace('.', readNumberSymbols(locale).decimal);
}

/** The reader's locale, from the browser, or the server's for a tag `Intl` doesn't take. */
export function readReaderLocale(): string {
  try {
    return Intl.getCanonicalLocales(navigator.language)[0] ?? SERVER_LOCALE;
  } catch {
    return SERVER_LOCALE;
  }
}

/** A value's text with its unit, as a screen reader hears it: `9.81 m/s²`, or `45°`. */
export function joinUnit(valueText: string, unit: string | undefined): string {
  if (unit === undefined || unit === '') {
    return valueText;
  }
  return ANGLE_UNITS.has(unit) ? `${valueText}${unit}` : `${valueText} ${unit}`;
}

/**
 * A number a reader typed in their locale, `1.234,5` in `de-DE`, or `undefined` for text that isn't
 * one. The locale's group separators and spaces are dropped, and its decimal mark read as a point. An
 * underscore groups too, as code writes `1_000`.
 */
export function parseLocaleNumber(text: string, locale: string): number | undefined {
  const {decimal, group} = readNumberSymbols(locale);
  const ungrouped = readLatinDigits(text, locale)
    .trim()
    .replace(DIRECTION_MARKS, '')
    .replace(GROUP_SPACES, '')
    .replaceAll(group, '')
    .replaceAll('_', '')
    .replace(TYPOGRAPHIC_MINUS, '-');
  const cleaned = decimal === '.' ? ungrouped : ungrouped.replace(decimal, '.');
  if (cleaned === '') {
    return undefined;
  }
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : undefined;
}
