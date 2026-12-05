import * as v from 'valibot';

import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';
import {INK_NAMES} from '#/theme.ts';

/*
 * Constants.
 */

export const MAX_EXPORTS = 1000;

/** More global names than a cell would make by mistake, so the notice stays short. */
export const MAX_LEAKED_GLOBALS = 20;

/** Past this many entries the oldest are dropped. */
export const MAX_LOG_ENTRIES = 500;

export const MAX_LOG_ENTRY_LENGTH = 10_000;

/** The most text one batch of a cell's log holds, so a flood of long entries stays a small message. */
export const MAX_LOG_BATCH_LENGTH = 1_000_000;

export const LOG_LEVELS = ['log', 'info', 'warn', 'error', 'debug'] as const;

/** Few enough that a forged legend costs nothing to refuse. */
export const MAX_LEGEND_ENTRIES = 50;

/** A level of an inspected value shows at most this many children, and counts the rest. */
export const MAX_INSPECTED_CHILDREN = 100;

/** Deeper than anyone opens a value by hand, so a longer path is forged. */
const MAX_INSPECTED_DEPTH = 100;

/*
 * Schemas.
 */

export const textSchema = v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH));

/**
 * Present only on a value the inspector can open, so a value that can't, and a record made before the
 * inspector, read the same.
 */
const isExpandableSchema = v.optional(v.literal(true));

export const exportColumnNamesSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_TABLE_COLUMNS),
  v.array(textSchema),
  v.readonly()
);

/** An exported value as one short line, since a function or a class instance can't cross `postMessage`. */
const exportPreviewSchema = v.strictObject({
  name: textSchema,
  preview: textSchema,
  isExpandable: isExpandableSchema,
  isPageElement: v.optional(v.literal(true)),
  /** Native frame schema from the successful run, including frames with no rows. */
  columns: v.optional(exportColumnNamesSchema)
});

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

/** One child of an inspected value: its key or index, and its own one-line preview. */
const inspectedEntrySchema = v.strictObject({
  label: textSchema,
  preview: textSchema,
  isExpandable: isExpandableSchema,
  /** Present only on a map's entry, whose key leads to its value, where other entries read `=`. */
  separator: v.optional(v.literal('=>'))
});

/** The child indices from an export down to the value inspected. */
export const inspectedPathSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_INSPECTED_DEPTH),
  v.array(v.pipe(v.number(), v.safeInteger(), v.minValue(0))),
  v.readonly()
);

/**
 * One level of an inspected value. `gone` when its path leads nowhere in the cell's last run, and
 * `unreadable` when reading it throws, as an author's getter or proxy may.
 */
export const inspectedLevelSchema = v.variant('outcome', [
  v.pipe(
    v.strictObject({
      outcome: v.literal('children'),
      entries: v.pipe(
        v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_INSPECTED_CHILDREN),
        v.array(inspectedEntrySchema),
        v.readonly()
      ),
      /** How many children the value has, which can exceed the entries sent. */
      totalCount: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
    }),
    v.check(level => level.totalCount >= level.entries.length, 'A level counts at least what it sends.')
  ),
  v.strictObject({outcome: v.literal('gone')}),
  v.strictObject({outcome: v.literal('unreadable')})
]);

/*
 * Inferred types.
 */

export type InspectedEntry = v.InferOutput<typeof inspectedEntrySchema>;

export type InspectedLevel = v.InferOutput<typeof inspectedLevelSchema>;
