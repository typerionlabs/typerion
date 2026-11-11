import * as v from 'valibot';

import {checkIsNodeSpecifier} from '#/cells/nodeSpecifier.ts';
import type {
  DataColumnType,
  Notebook,
  PublishedNotebookSnapshot,
  ReadPart,
  ResultColumnType
} from '#/types/notebook.ts';

/*
 * Constants.
 */

/** A cell's name, also its import specifier, `cell:<name>`. */
export const CELL_NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

export const READ_PARTS: readonly ReadPart[] = ['code', 'output'];

export const DATA_COLUMN_TYPES: readonly DataColumnType[] = ['number', 'text', 'boolean', 'date'];

export const RESULT_COLUMN_TYPES: readonly ResultColumnType[] = [...DATA_COLUMN_TYPES, 'other'];

const BRACES_WORD = /^[\w-]+$/;

const ONE_LINE = /^[^\n\r]*$/;

export const SHA256_PATTERN = /^[0-9a-f]{64}$/;

export const INVISIBLE_TEXT = /^[\s\p{Z}\p{Cf}\p{Cc}]*$/u;

/*
 * Schemas.
 */

const sha256Schema = v.pipe(v.string(), v.regex(SHA256_PATTERN, 'is not 64 lowercase hex digits.'));

export const PublishedNotebookSnapshotSchema = v.strictObject({
  source: v.string(),
  sha256: sha256Schema,
  manifest: v.pipe(
    v.array(
      v.strictObject({
        path: v.string(),
        sha256: sha256Schema,
        bytes: v.pipe(
          v.number(),
          v.check(value => Number.isSafeInteger(value) && value >= 0, 'is not a nonnegative safe integer.')
        )
      })
    ),
    v.check(
      entries => entries.every((entry, index) => index === 0 || entries[index - 1].path < entry.path),
      'must have unique paths in ascending UTF-16 code-unit order.'
    )
  )
}) satisfies v.GenericSchema<unknown, PublishedNotebookSnapshot>;

const oneLineSchema = v.pipe(v.string(), v.regex(ONE_LINE, 'holds a line break, which braces cannot.'));

const wordSchema = v.pipe(
  v.string(),
  v.regex(BRACES_WORD, 'uses characters other than letters, digits, _ and -.')
);

const cellFields = {
  name: v.pipe(
    v.string(),
    v.regex(CELL_NAME_PATTERN, 'is not a cell name: use lowercase letters, digits and dashes.')
  ),
  source: v.string(),
  read: v.undefinedable(v.array(v.picklist(READ_PARTS))),
  classes: v.array(wordSchema),
  attributes: v.array(v.tuple([wordSchema, oneLineSchema])),
  shell: v.undefinedable(v.strictObject({html: v.string(), css: v.string()}))
};

const cellSchema = v.variant('language', [
  v.strictObject({...cellFields, language: v.picklist(['md', 'ts', 'py'])}),
  v.strictObject({
    ...cellFields,
    language: v.literal('data'),
    key: v.undefinedable(v.string()),
    set: v.array(v.string()),
    types: v.array(
      v.strictObject({
        name: v.string(),
        type: v.picklist(DATA_COLUMN_TYPES)
      })
    )
  }),
  v.strictObject({
    ...cellFields,
    language: v.literal('sql'),
    columns: v.undefinedable(
      v.array(
        v.strictObject({name: v.string(), type: v.picklist(RESULT_COLUMN_TYPES), hasBlank: v.boolean()})
      )
    )
  }),
  v.strictObject({
    ...cellFields,
    language: v.literal('r'),
    shares: v.undefinedable(
      v.array(
        v.strictObject({
          name: v.pipe(v.string(), v.nonEmpty('needs a name.')),
          type: v.pipe(v.string(), v.nonEmpty('needs a type.'))
        })
      )
    )
  })
]);

/** A value YAML writes and reads back the same: no dates, functions or `undefined`. */
const yamlValueSchema: v.GenericSchema<unknown> = v.union([
  v.string(),
  v.pipe(v.number(), v.finite()),
  v.boolean(),
  v.null(),
  v.array(v.lazy(() => yamlValueSchema)),
  v.pipe(
    v.custom<Record<string, unknown>>(checkIsPlainObject, 'is not plain data.'),
    v.record(
      v.string(),
      v.lazy(() => yamlValueSchema)
    )
  )
]);

/** A value TOML writes and reads back the same, dates included. TOML has no null. */
const tomlValueSchema: v.GenericSchema<unknown> = v.union([
  v.string(),
  v.number(),
  v.boolean(),
  v.date(),
  v.array(v.lazy(() => tomlValueSchema)),
  v.pipe(
    v.custom<Record<string, unknown>>(checkIsPlainObject, 'is not plain data.'),
    v.record(
      v.string(),
      v.lazy(() => tomlValueSchema)
    )
  )
]);

const lockEntrySchema = v.strictObject({
  version: v.string(),
  sha256: v.undefinedable(v.pipe(v.string(), v.regex(SHA256_PATTERN, 'is not 64 lowercase hex digits.')))
});

/** An ecosystem with no entries is left out, as a reader leaves it out. */
const lockEcosystemSchema = createLockEcosystemSchema(lockEntrySchema);

const pythonRootEntrySchema = v.strictObject({
  ...lockEntrySchema.entries,
  isRoot: v.literal(true),
  closureSha256: v.optional(v.pipe(v.string(), v.regex(SHA256_PATTERN, 'is not 64 lowercase hex digits.')))
});

const lockTablesSchema = v.strictObject({
  npm: lockEcosystemSchema,
  pypi: lockEcosystemSchema,
  cran: lockEcosystemSchema
});

const resolvedLockTablesSchema = v.strictObject({
  ...lockTablesSchema.entries,
  pypi: createLockEcosystemSchema(v.union([lockEntrySchema, pythonRootEntrySchema]))
});

export const notebookImportPinsSchema = v.pipe(
  v.custom<Record<string, unknown>>(checkIsPlainObject, 'is not a plain table.'),
  v.check(
    entries => Object.getOwnPropertyNames(entries).every(checkIsNodeSpecifier),
    'has a noncanonical notebook specifier.'
  ),
  v.record(v.string(), sha256Schema)
);

export const notebookSchema = v.strictObject({
  title: v.pipe(
    v.string(),
    v.check(
      title => title === '' || !INVISIBLE_TEXT.test(title),
      'holds only invisible characters, which read as no title.'
    )
  ),
  summary: v.string(),
  preview: v.undefinedable(v.string()),
  frontMatter: v.record(v.string(), yamlValueSchema),
  cells: v.array(cellSchema),
  references: v.string(),
  lock: v.strictObject({
    packages: lockTablesSchema,
    resolved: resolvedLockTablesSchema,
    imports: v.optional(notebookImportPinsSchema),
    kept: v.record(v.string(), tomlValueSchema)
  })
}) satisfies v.GenericSchema<unknown, Notebook>;

/*
 * Helpers.
 */

/**
 * Checked on the input, since a record schema takes any object and returns a plain copy, so a date or a
 * map would pass as one with no keys.
 */
function checkIsPlainObject(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function createLockEcosystemSchema<const Schema extends v.GenericSchema>(entry: Schema) {
  return v.optional(
    v.pipe(
      v.record(v.string(), entry),
      v.check(entries => Object.keys(entries).length > 0, 'has no entries, so leave the ecosystem out.')
    )
  );
}
