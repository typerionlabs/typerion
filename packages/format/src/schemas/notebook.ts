import * as v from 'valibot';

import {quoteAuthorText} from '#/authorText.ts';
import {checkIsNodeSpecifier} from '#/cells/nodeSpecifier.ts';
import {describeDataPathProblem, findDataPathCollision} from '#/dataPath.ts';
import {luaPackageFilesSchema, SHA256_PATTERN} from '#/schemas/lock.ts';
import type {
  DataColumnType,
  Notebook,
  PublishedNotebookSnapshot,
  ReadPart,
  ResultColumnType
} from '#/types/notebook.ts';

export {CRAN_PACKAGE_NAME_PATTERN, CRAN_PACKAGE_VERSION_PATTERN} from '#/cranPackages.ts';
export {findDataPathCollision, findDataPathProblem, MAX_DATA_PATH_LENGTH} from '#/dataPath.ts';

/*
 * Constants.
 */

/** A cell's name, also its import specifier, `cell:<name>`. */
export const CELL_NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

export const READ_PARTS: readonly ReadPart[] = ['code', 'output'];

export const DATA_COLUMN_TYPES: readonly DataColumnType[] = ['number', 'text', 'boolean', 'date'];

export const RESULT_COLUMN_TYPES: readonly ResultColumnType[] = [
  ...DATA_COLUMN_TYPES,
  'datetime',
  'time',
  'bytes',
  'other'
];

const BRACES_WORD = /^[\w-]+$/;

const ONE_LINE = /^[^\n\r]*$/;

export const INVISIBLE_TEXT = /^[\s\p{Z}\p{Cf}\p{Cc}]*$/u;

const IMPORTS_NOT_TABLE =
  'The lock\'s `imports` is a table of notebooks and their SHA-256s, such as `"typerion:milo/stars" = "<64 hex digits>"`.';

const DATA_NOT_TABLE =
  'The lock\'s `data` is a table of file paths and their SHA-256s, such as `"data/stars.csv" = "<64 hex digits>"`.';

/*
 * Schemas.
 */

const sha256Schema = v.pipe(v.string(), v.regex(SHA256_PATTERN, 'is not 64 lowercase hex digits.'));

/** A notebook's file, named relative to the notebook, whose problem names the path. */
export const dataPathSchema = v.pipe(
  v.string(),
  v.rawCheck(({dataset, addIssue}) => {
    const problem = dataset.typed ? describeDataPathProblem(dataset.value) : undefined;
    if (problem !== undefined) {
      addIssue({message: problem});
    }
  })
);

/** A bibliography's source as it is cited, each optional field absent when its entry has none. */
export const sourceRecordSchema = v.strictObject({
  key: v.string(),
  authors: v.array(v.string()),
  title: v.string(),
  year: v.optional(v.string()),
  venue: v.optional(v.string()),
  url: v.optional(v.string()),
  doi: v.optional(v.string()),
  licence: v.optional(v.string()),
  note: v.optional(v.string())
});

/** The lock's `[data]` table: each file's path to its SHA-256. */
export const notebookDataPinsSchema = createPinsSchema(DATA_NOT_TABLE, findDataPinsProblem);

export const PublishedNotebookSnapshotSchema = v.strictObject({
  source: v.string(),
  sha256: sha256Schema,
  manifest: v.pipe(
    v.array(
      v.strictObject({
        path: dataPathSchema,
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
    ),
    v.rawCheck(({dataset, addIssue}) => {
      const collision = dataset.typed
        ? findDataPathCollision(dataset.value.map(({path}) => path))
        : undefined;
      if (collision !== undefined) {
        addIssue({message: collision});
      }
    })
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
  v.strictObject({...cellFields, language: v.picklist(['md', 'ts', 'py', 'lua'])}),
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

const luaLockEntrySchema = v.strictObject({
  ...lockEntrySchema.entries,
  lua: v.optional(luaPackageFilesSchema)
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
  cran: lockEcosystemSchema,
  luarocks: createLockEcosystemSchema(luaLockEntrySchema)
});

const resolvedLockTablesSchema = v.strictObject({
  ...lockTablesSchema.entries,
  pypi: createLockEcosystemSchema(v.union([lockEntrySchema, pythonRootEntrySchema])),
  luarocks: createLockEcosystemSchema(
    v.union([
      luaLockEntrySchema,
      v.strictObject({...pythonRootEntrySchema.entries, lua: v.optional(luaPackageFilesSchema)})
    ])
  )
});

/** The lock's `[imports]` table: each published notebook's address to its snapshot's SHA-256. */
export const notebookImportPinsSchema = createPinsSchema(IMPORTS_NOT_TABLE, findImportPinsProblem);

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
    data: v.optional(notebookDataPinsSchema),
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

/** The first problem in source order: a path, then its hash, then a case collision. */
function findDataPinsProblem(pins: Record<string, unknown>): string | undefined {
  const paths = Object.getOwnPropertyNames(pins);
  for (const path of paths) {
    const pathProblem = describeDataPathProblem(path);
    if (pathProblem !== undefined) {
      return pathProblem;
    }
    const sha256: unknown = Reflect.get(pins, path);
    if (typeof sha256 !== 'string' || !SHA256_PATTERN.test(sha256)) {
      return `\`${path}\` needs its SHA-256 as 64 lowercase hex digits.`;
    }
  }
  return findDataPathCollision(paths);
}

/** A table of keys to text, whose one problem is a sentence for an author. */
function createPinsSchema(
  notTable: string,
  findProblem: (pins: Record<string, unknown>) => string | undefined
) {
  return v.pipe(
    v.custom<Record<string, unknown>>(checkIsPlainObject, notTable),
    v.rawCheck(({dataset, addIssue}) => {
      const problem = dataset.typed ? findProblem(dataset.value) : undefined;
      if (problem !== undefined) {
        addIssue({message: problem});
      }
    }),
    v.record(v.string(), v.string())
  );
}

function findImportPinsProblem(pins: Record<string, unknown>): string | undefined {
  for (const specifier of Object.getOwnPropertyNames(pins)) {
    if (!checkIsNodeSpecifier(specifier)) {
      return `The lock's import ${quoteAuthorText(specifier)} isn't a notebook's address. Write it in lowercase letters, digits and dashes, such as \`typerion:milo/stars\`.`;
    }
    const sha256: unknown = Reflect.get(pins, specifier);
    if (typeof sha256 !== 'string' || !SHA256_PATTERN.test(sha256)) {
      return `The lock's import ${quoteAuthorText(specifier)} needs its SHA-256 as 64 lowercase hex digits.`;
    }
  }
  return undefined;
}
