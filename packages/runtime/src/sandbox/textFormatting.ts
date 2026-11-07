import {formatReadableNumber} from '@typerionlabs/format/numbers';

import {formatPreview} from '#/sandbox/formatValue.ts';
import {checkIsSignal} from '#/sandbox/signals.ts';

/*
 * Constants.
 */

const SERVER_LOCALE = 'en-US';
const readerLocales = new Map<string, string>();

/*
 * Helpers.
 */

/** A signal subscribes the current effect. Plain strings remain prose, not quoted previews. */
export function formatTextValue(value: unknown, locale?: string): string {
  const plain = checkIsSignal(value) ? value.get() : value;
  if (plain === undefined || plain === null) {
    return '';
  }
  if (typeof plain === 'string') {
    return plain;
  }
  if (typeof plain === 'number') {
    return formatReadableNumber(plain, locale ?? readReaderLocale());
  }
  if (typeof plain === 'bigint' || plain instanceof Date) {
    return plain.toLocaleString(locale ?? readReaderLocale());
  }
  if (typeof plain === 'boolean') {
    return String(plain);
  }
  return formatPreview(plain);
}

function readReaderLocale(): string {
  if (typeof navigator === 'undefined') {
    return SERVER_LOCALE;
  }
  const language = navigator.language;
  const known = readerLocales.get(language);
  if (known !== undefined) {
    return known;
  }
  try {
    const locale = new Intl.Locale(language).toString();
    readerLocales.set(language, locale);
    return locale;
  } catch {
    readerLocales.set(language, SERVER_LOCALE);
    return SERVER_LOCALE;
  }
}
