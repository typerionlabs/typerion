/*
 * Types.
 */

export type NumberPrecision = 'computed' | 'source';

type NumberStyle = 'control' | 'prose' | 'exact' | 'display';
type FormatStyle = NumberStyle | `${NumberStyle}-power` | 'plain' | 'digits' | 'whole';
type NumberSymbols = {readonly decimal: string; readonly group: string};
type DigitReader = {readonly digits: string; readonly pattern: RegExp};

/*
 * Constants.
 */

const POWER_ABOVE = 1e9;
const POWER_BELOW = 1e-6;
const EXACT_DIGITS = 17;
const DISPLAY_DIGITS = 6;
const INTEGER_TEXT = /^-?(0|[1-9]\d*)$/;
const PREVIEW_COLLECTION = /^(?:[[{]|(?:Map\(\d+\)|Set\(\d+\)|\w+) \{)/;
const PREVIEW_VALUES =
  /"(?:[^"\\]|\\.)*(?:"|$)|\/(?:[^/\\]|\\.)*\/[a-z]*|(?<![\w.+/-])-?\d+(?:\.\d+)?(?:e[+-]?\d+)?(?![\w.+/-])/gu;
const SAMPLE_NUMBER = 12_345.6;
const LATIN_DIGITS = '0123456789';
const TYPOGRAPHIC_MINUS = /^[\u2212\u2013]/;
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

const FORMAT_OPTIONS: Readonly<Record<FormatStyle, Intl.NumberFormatOptions>> = {
  control: {
    maximumFractionDigits: 3,
    maximumSignificantDigits: 4,
    roundingPriority: 'morePrecision',
    useGrouping: 'min2'
  },
  prose: {
    maximumFractionDigits: 0,
    maximumSignificantDigits: 3,
    roundingPriority: 'morePrecision',
    useGrouping: 'min2'
  },
  exact: {maximumSignificantDigits: EXACT_DIGITS, useGrouping: false},
  display: {maximumSignificantDigits: DISPLAY_DIGITS, useGrouping: false},
  'display-power': {notation: 'scientific', maximumSignificantDigits: DISPLAY_DIGITS},
  'control-power': {notation: 'scientific', maximumSignificantDigits: 4},
  'prose-power': {notation: 'scientific', maximumSignificantDigits: 3},
  'exact-power': {notation: 'scientific', maximumSignificantDigits: EXACT_DIGITS},
  plain: {},
  whole: {maximumFractionDigits: 0, useGrouping: false},
  digits: {useGrouping: false}
};

const formatsByLocale = new Map<string, Partial<Record<FormatStyle, Intl.NumberFormat>>>();
const symbolsByLocale = new Map<string, NumberSymbols>();
const digitReadersByLocale = new Map<string, DigitReader>();

/*
 * Helpers.
 */

/** A control keeps up to three decimals or four significant digits, without hiding a small value. */
export function formatControlValue(value: number, locale: string): string {
  return formatNumber(value, locale, 'control');
}

/** Prose keeps three significant digits without rounding whole digits away, including years. */
export function formatReadableNumber(value: number, locale: string): string {
  return formatNumber(value, locale, 'prose');
}

/** Preserves a stored number's significant digits without grouping its whole part. */
export function formatExactNumber(value: number, locale: string): string {
  return formatNumber(value, locale, 'exact');
}

/**
 * Computed numeric text keeps whole integers and six significant digits otherwise. Source values keep
 * every stored digit. Authored text stays verbatim, including padded decimals, units and quoted strings.
 */
export function formatDisplayNumberText(
  text: string,
  locale: string,
  precision: NumberPrecision = 'computed'
): string {
  const value = Number(text);
  if (text === '-0') {
    return text;
  }
  if (INTEGER_TEXT.test(text)) {
    const integer = Number.isSafeInteger(value) ? value : BigInt(text);
    return readNumberFormat(locale, 'whole').format(integer);
  }
  if (!Number.isFinite(value) || String(value) !== text) {
    return text;
  }
  if (Number.isInteger(value)) {
    return readNumberFormat(locale, 'whole').format(value);
  }
  return formatNumber(value, locale, precision === 'source' ? 'exact' : 'display');
}

/** Inspector previews have no precision provenance, so their numeric tokens keep every stored digit. */
export function formatDisplayPreview(text: string, locale: string): string {
  if (!PREVIEW_COLLECTION.test(text)) {
    return formatDisplayNumberText(text, locale, 'source');
  }
  return text.replace(PREVIEW_VALUES, token => {
    if (token.startsWith('"') || token.startsWith('/')) {
      return token;
    }
    return formatDisplayNumberText(token, locale, 'source');
  });
}

/** Raises decimal digits and the minus sign while preserving other text. */
export function toSuperscript(text: string): string {
  return text.replace(/[-\d]/g, digit => SUPERSCRIPT_DIGITS[digit] ?? digit);
}

/** The locale's decimal mark and group separator, shared by numeric input readers. */
export function readNumberSymbols(locale: string): {readonly decimal: string; readonly group: string} {
  const known = symbolsByLocale.get(locale);
  if (known !== undefined) {
    return known;
  }
  const parts = readNumberFormat(locale, 'plain').formatToParts(SAMPLE_NUMBER);
  const symbols = {
    decimal: parts.find(part => part.type === 'decimal')?.value ?? '.',
    group: parts.find(part => part.type === 'group')?.value ?? ','
  };
  symbolsByLocale.set(locale, symbols);
  return symbols;
}

/** Reads localized digits as `0` to `9`, leaving signs, separators and other text unchanged. */
export function readLatinDigits(text: string, locale: string): string {
  const reader = readDigitReader(locale);
  if (reader.digits === LATIN_DIGITS) {
    return text;
  }
  return text.replace(reader.pattern, digit => String(reader.digits.indexOf(digit)));
}

function formatNumber(value: number, locale: string, style: NumberStyle): string {
  if (checkIsPowerOfTenSize(value)) {
    return formatPowerOfTen(value, locale, style);
  }
  return readNumberFormat(locale, style).format(value);
}

function checkIsPowerOfTenSize(value: number): boolean {
  const size = Math.abs(value);
  return size >= POWER_ABOVE ? Number.isFinite(value) : size > 0 && size < POWER_BELOW;
}

function readNumberFormat(locale: string, style: FormatStyle): Intl.NumberFormat {
  const known = formatsByLocale.get(locale);
  const formats: Partial<Record<FormatStyle, Intl.NumberFormat>> = known ?? {};
  if (known === undefined) {
    formatsByLocale.set(locale, formats);
  }
  formats[style] ??= new Intl.NumberFormat(locale, FORMAT_OPTIONS[style]);
  return formats[style];
}

function readDigitReader(locale: string): DigitReader {
  const known = digitReadersByLocale.get(locale);
  if (known !== undefined) {
    return known;
  }
  const format = readNumberFormat(locale, 'digits');
  const digits = Array.from(LATIN_DIGITS, digit => format.format(Number(digit))).join('');
  const reader = {digits, pattern: new RegExp(`[${digits}]`, 'gu')};
  digitReadersByLocale.set(locale, reader);
  return reader;
}

/** A mantissa that rounds to ten carries into the exponent, as `9.9999e9` becomes `1 × 10¹⁰`. */
function formatPowerOfTen(value: number, locale: string, style: NumberStyle): string {
  const parts = readNumberFormat(locale, `${style}-power`).formatToParts(value);
  const separator = parts.findIndex(part => part.type === 'exponentSeparator');
  const mantissa = parts
    .slice(0, separator)
    .map(part => part.value)
    .join('');
  const exponent = readLatinDigits(
    parts
      .slice(separator + 1)
      .filter(part => part.type !== 'literal')
      .map(part => part.value)
      .join(''),
    locale
  ).replace(TYPOGRAPHIC_MINUS, '-');
  return `${mantissa} × 10${toSuperscript(exponent)}`;
}
