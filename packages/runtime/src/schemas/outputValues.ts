import * as v from 'valibot';

import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {INK_NAMES} from '#/theme.ts';

/*
 * Constants.
 */

export const MAX_EXPORTS = 1000;

/** Past this many entries the oldest are dropped. */
export const MAX_LOG_ENTRIES = 500;

export const MAX_LOG_ENTRY_LENGTH = 10_000;

/** The most text one batch of a cell's log holds, so a flood of long entries stays a small message. */
export const MAX_LOG_BATCH_LENGTH = 1_000_000;

export const LOG_LEVELS = ['log', 'info', 'warn', 'error', 'debug'] as const;

/** Few enough that a forged legend costs nothing to refuse. */
export const MAX_LEGEND_ENTRIES = 50;

/*
 * Schemas.
 */

export const textSchema = v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH));

/** An exported value as one short line, since a function or a class instance can't cross `postMessage`. */
const exportPreviewSchema = v.strictObject({name: textSchema, preview: textSchema});

/** The length is checked first, so a forged list of millions costs nothing to refuse. */
export const exportsSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_EXPORTS),
  v.array(exportPreviewSchema)
);

export const logEntrySchema = v.strictObject({
  level: v.picklist(LOG_LEVELS),
  text: v.pipe(v.string(), v.maxLength(MAX_LOG_ENTRY_LENGTH))
});

/** The count and the total length are checked first, so a forged flood costs nothing to refuse. */
export const logEntriesSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_LOG_ENTRIES),
  v.array(logEntrySchema),
  v.check(
    entries => entries.reduce((total, entry) => total + entry.text.length, 0) <= MAX_LOG_BATCH_LENGTH,
    'A batch of a log holds at most its cap of text.'
  )
);

export const legendEntrySchema = v.strictObject({ink: v.picklist(INK_NAMES), label: textSchema});

/** The count is checked first, so a forged list of millions costs nothing to refuse. */
export const legendEntriesSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_LEGEND_ENTRIES),
  v.array(legendEntrySchema)
);
