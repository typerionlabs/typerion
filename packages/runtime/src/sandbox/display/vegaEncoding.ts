import type {ChartCategory} from '#/schemas/chartPicks.ts';

/** Reads the first authored encoding for a channel across supported Vega-Lite compositions. */
export function readVegaEncoding(
  spec: unknown,
  channel: string
): Readonly<Record<string, unknown>> | undefined {
  if (!checkIsRecord(spec)) {
    return undefined;
  }
  const encoding = checkIsRecord(spec.encoding) ? spec.encoding[channel] : undefined;
  if (checkIsRecord(encoding)) {
    return encoding;
  }
  const nested = readVegaEncoding(spec.spec, channel);
  if (nested !== undefined) {
    return nested;
  }
  for (const key of ['layer', 'concat', 'hconcat', 'vconcat'] as const) {
    const views = spec[key];
    if (Array.isArray(views)) {
      for (const view of views) {
        const found = readVegaEncoding(view, channel);
        if (found !== undefined) {
          return found;
        }
      }
    }
  }
  return undefined;
}

/*
 * Helpers.
 */

/** Keeps numeric-looking text distinct from numbers in discrete domains. */
export function toVegaCategory(value: unknown): ChartCategory {
  if (typeof value === 'number') {
    return value;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  return String(value);
}

/** Normalizes date-valued scale inversions to epoch milliseconds. */
export function toVegaNumber(value: unknown): number {
  if (value instanceof Date) {
    return value.getTime();
  }
  return Number(value);
}

function checkIsRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
