/*
 * Constants.
 */

const SIZE_UNITS = ['KB', 'MB', 'GB'] as const;

const BYTES_PER_UNIT = 1000;

/** Below this many of a unit, a size shows a tenth of one. */
const TENTHS_BELOW = 10;

/** `48 KB`, `2.4 MB`: a decimal place below 10, as a file browser shows sizes. */
export function formatFileSize(bytes: number): string {
  const rounded = roundFileSize(bytes);
  if (rounded < BYTES_PER_UNIT) {
    return rounded === 1 ? '1 byte' : `${rounded} bytes`;
  }
  const exponent = readExponent(rounded);
  const amount = rounded / BYTES_PER_UNIT ** exponent;
  const shown = amount < TENTHS_BELOW ? amount.toFixed(1).replace(/\.0$/, '') : Math.round(amount).toString();
  return `${shown} ${SIZE_UNITS[exponent - 1] ?? 'GB'}`;
}

/*
 * Helpers.
 */

/**
 * `bytes` at the precision `formatFileSize` shows it: to a tenth of its unit below 10 of them, and to a
 * whole one from 10, so a limit judged on it never contradicts the size a reader is shown.
 */
export function roundFileSize(bytes: number): number {
  if (bytes < BYTES_PER_UNIT) {
    return bytes;
  }
  const unit = BYTES_PER_UNIT ** readExponent(bytes);
  const amount = bytes / unit;
  // `toFixed` rounds as the size is printed, a half included, so the two never disagree.
  if (amount < TENTHS_BELOW) {
    return Math.round(Number(amount.toFixed(1)) * unit);
  }
  return Math.round(amount) * unit;
}

/** Which unit a size reads in, by whole powers, so no rounding of a logarithm decides it. */
function readExponent(bytes: number): number {
  let exponent = 1;
  while (exponent < SIZE_UNITS.length && bytes >= BYTES_PER_UNIT ** (exponent + 1)) {
    exponent += 1;
  }
  return exponent;
}
