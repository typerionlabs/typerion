/*
 * How a control writes the number it holds, and reads back the one a reader types, in the reader's
 * locale. A value never changes with the locale, only the text it is shown as.
 */

/*
 * Constants.
 */

/** The locale a server writes in, since it can't know the reader's. React Aria's matches it. */
export const SERVER_LOCALE = 'en-US';

/**
 * Up to three decimals, or four significant digits where that keeps more, so a small value never reads
 * as zero, and grouped only from five digits on, so a year reads `1992` while `10,650` still groups.
 */
const VALUE_OPTIONS: Intl.NumberFormatOptions = {
  maximumFractionDigits: 3,
  maximumSignificantDigits: 4,
  roundingPriority: 'morePrecision',
  useGrouping: 'min2'
};

/** A value this large, or this small and not zero, reads as a power of ten: `5.972 × 10²⁴`. */
const POWER_ABOVE = 1e9;
const POWER_BELOW = 1e-6;

/** A power of ten's mantissa keeps a control's four significant digits, `5.972 × 10²⁴`. */
const MANTISSA_DIGITS = 4;

/** The sample a locale's decimal mark and group separator are read from. */
const SAMPLE_NUMBER = 12_345.6;

/** Spaces a locale may group digits with, which a reader may type as a plain space. */
const GROUP_SPACES = /[\s\u00A0\u202F]/g;

/** A minus as a typographic dash, which a reader may paste. */
const TYPOGRAPHIC_MINUS = /^[\u2212\u2013]/;

/** The direction marks a right-to-left locale writes around a sign, which carry no value. */
const DIRECTION_MARKS = /[\u061C\u200E\u200F]/g;

const LATIN_DIGITS = '0123456789';

/** Units written hard against their number, as `45°` is, rather than after a space. */
const ANGLE_UNITS: ReadonlySet<string> = new Set(['°', '′', '″']);

const SUPERSCRIPT_DIGITS: Readonly<Record<string, string>> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '-': '⁻'
};

const numberFormats = new Map<string, Intl.NumberFormat>();

/*
 * Helpers.
 */

/** A control's number as it reads at rest: grouped past four digits, or a power of ten when huge or tiny. */
export function formatControlValue(value: number, locale: string): string {
  const size = Math.abs(value);
  const isPowerOfTen = Number.isFinite(value) && size !== 0 && (size < POWER_BELOW || size >= POWER_ABOVE);
  return isPowerOfTen
    ? formatPowerOfTen(value, locale)
    : readNumberFormat(locale, VALUE_OPTIONS).format(value);
}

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

/** A number format in `locale`, made once per locale and options. */
function readNumberFormat(locale: string, options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  const key = `${locale} ${JSON.stringify(options)}`;
  const known = numberFormats.get(key);
  if (known !== undefined) {
    return known;
  }
  const format = new Intl.NumberFormat(locale, options);
  numberFormats.set(key, format);
  return format;
}

function readNumberSymbols(locale: string): {readonly decimal: string; readonly group: string} {
  const parts = readNumberFormat(locale).formatToParts(SAMPLE_NUMBER);
  return {
    decimal: parts.find(part => part.type === 'decimal')?.value ?? '.',
    group: parts.find(part => part.type === 'group')?.value ?? ','
  };
}

/**
 * `text` with the locale's own digits, as `ar-EG`'s `٠١٢`, read as `0` to `9`, so a reader may type either.
 */
function readLatinDigits(text: string, locale: string): string {
  const format = readNumberFormat(locale, {useGrouping: false});
  const digits = Array.from({length: LATIN_DIGITS.length}, (_, digit) => format.format(digit)).join('');
  if (digits === LATIN_DIGITS) {
    return text;
  }
  return text.replace(new RegExp(`[${digits}]`, 'gu'), digit => String(digits.indexOf(digit)));
}

/**
 * `value` as a power of ten, its mantissa from 1 to under 10. A mantissa that rounds up to ten carries
 * into the power, so 9.9999e9 is 1 × 10¹⁰.
 */
function formatPowerOfTen(value: number, locale: string): string {
  const parts = readNumberFormat(locale, {
    notation: 'scientific',
    maximumSignificantDigits: MANTISSA_DIGITS
  }).formatToParts(value);
  const separator = parts.findIndex(part => part.type === 'exponentSeparator');
  const mantissa = parts
    .slice(0, separator)
    .map(part => part.value)
    .join('');
  const exponent = readLatinDigits(
    parts
      .slice(separator + 1)
      .map(part => part.value)
      .join(''),
    locale
  ).replace(TYPOGRAPHIC_MINUS, '-');
  return `${mantissa} × 10${exponent.replace(/[-\d]/g, digit => SUPERSCRIPT_DIGITS[digit] ?? digit)}`;
}
