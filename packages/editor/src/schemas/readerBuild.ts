/*
 * A reader build as a host stores it: a plain value it can write as JSON and read back, and the one
 * function that reads it, so a host carries no defaults of its own for an older or newer build.
 */

import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import type {RunCell} from '@typerionlabs/runtime';
import {readerImportsSchema, runCellsSchema} from '@typerionlabs/runtime/schemas';
import * as v from 'valibot';

import {NEWER_PAGE, readReaderPage, UNREADABLE_PAGE} from '#/readerPage.ts';
import type {NotebookReaderSource} from '#/types/reader.ts';

/*
 * Types.
 */

/** What reading a stored build gives: the build, or why it can't be shown, in a reader's words. */
export type ReaderBuildReading =
  | {readonly kind: 'read'; readonly source: NotebookReaderSource}
  | {readonly kind: 'newer'; readonly message: string}
  | {readonly kind: 'malformed'; readonly message: string};

/** A build as it's stored: the notebook as its file text, and the prepared parts as plain JSON. */
export type StoredReaderBuild = v.InferInput<typeof storedBuildSchema>;

/** The language a cell runs in, which its program cell must run in too. */
type RunLanguage = 'javascript' | 'python' | 'r' | 'sql';

/*
 * Constants.
 */

/**
 * Starts at 4: versions 1 to 3 were this build stored whole, before core owned its shape. Never renumber
 * it. Raise it when a stored field is removed, renamed or retyped, or one is added with no meaning when
 * absent.
 */
export const READER_BUILD_VERSION = 4;

const RUN_LANGUAGES: Readonly<Partial<Record<Notebook['cells'][number]['language'], RunLanguage>>> = {
  py: 'python',
  r: 'r',
  sql: 'sql'
};

const NEWER: ReaderBuildReading = {kind: 'newer', message: NEWER_PAGE};

const MALFORMED: ReaderBuildReading = {kind: 'malformed', message: UNREADABLE_PAGE};

/*
 * Schemas.
 */

const versionSchema = v.object({version: v.pipe(v.number(), v.integer())});

/** A key that's always written, as `null` when its value is `undefined`. */
function undefinable<const Schema extends v.GenericSchema>(schema: Schema) {
  return v.pipe(
    v.nullable(schema),
    v.transform(value => value ?? undefined)
  );
}

/** A key that may be absent, or `null` when it was written with no value. */
function optional<const Schema extends v.GenericSchema>(schema: Schema) {
  return v.pipe(
    v.optional(v.nullable(schema)),
    v.transform(value => value ?? undefined)
  );
}

/** A `Map` stored as its `[key, value]` entries, in order, each key once. */
function entries<const Schema extends v.GenericSchema>(schema: Schema) {
  return v.pipe(
    v.array(v.strictTuple([v.string(), schema])),
    v.check(pairs => new Set(pairs.map(([key]) => key)).size === pairs.length, 'repeats a key.'),
    v.transform(pairs => new Map(pairs))
  );
}

const textValueKeySchema = v.strictObject({expression: v.string(), occurrence: v.number()});

const partsSchema = v.array(v.union([v.string(), textValueKeySchema]));

const textCitationSchema = v.strictObject({
  key: v.string(),
  locator: undefinable(v.string()),
  from: v.number(),
  to: v.number(),
  keyFrom: v.number(),
  keyTo: v.number()
});

const mathDrawingSchema = v.strictObject({
  html: v.string(),
  expressions: v.array(textValueKeySchema),
  valuePrefix: v.string()
});

const textSlotSchema = v.union([
  v.strictObject({value: textValueKeySchema}),
  v.strictObject({citations: v.array(textCitationSchema)}),
  v.strictObject({noteReference: v.string(), occurrence: v.number()}),
  v.strictObject({
    attribute: v.strictObject({name: v.picklist(['href', 'src', 'alt', 'title']), parts: partsSchema})
  }),
  v.strictObject({
    diagram: v.strictObject({
      language: v.picklist(['mermaid', 'dot']),
      parts: partsSchema,
      problem: optional(v.string())
    })
  }),
  v.strictObject({
    formula: mathDrawingSchema,
    textParts: partsSchema,
    isStale: v.boolean(),
    problem: optional(v.string())
  }),
  v.strictObject({formulaError: v.string()})
]);

const preparedTextMarkSchema = v.variant('kind', [
  v.strictObject({
    kind: v.literal('citation'),
    citation: textCitationSchema,
    withinNote: optional(v.number())
  }),
  v.strictObject({
    kind: v.literal('note-reference'),
    id: v.string(),
    occurrence: v.number(),
    from: v.number(),
    to: v.number(),
    withinNote: optional(v.number())
  }),
  v.strictObject({
    kind: v.literal('note-definition'),
    definitionIndex: v.number(),
    from: v.number(),
    to: v.number(),
    idFrom: v.number(),
    idTo: v.number(),
    withinNote: optional(v.number())
  })
]);

const preparedTextTemplateSchema = v.strictObject({
  source: v.string(),
  expressions: v.array(v.string()),
  html: v.string(),
  slots: v.array(textSlotSchema),
  marks: v.array(preparedTextMarkSchema),
  notes: v.array(v.strictObject({id: v.string(), html: v.string()})),
  // A formula that failed to draw keeps its place as `null`, so later ones keep their ordinals.
  formulas: v.array(v.nullable(mathDrawingSchema))
});

const sourceRecordSchema = v.strictObject({
  key: v.string(),
  authors: v.array(v.string()),
  title: v.string(),
  year: optional(v.string()),
  venue: optional(v.string()),
  url: optional(v.string()),
  doi: optional(v.string()),
  licence: optional(v.string()),
  note: optional(v.string())
});

const readerProblemSchema = v.strictObject({
  from: v.number(),
  line: v.number(),
  column: v.number(),
  message: v.string(),
  code: undefinable(v.string())
});

const textMarksSchema = v.strictObject({
  citations: entries(v.number()),
  notes: entries(v.number()),
  idPrefix: optional(v.string()),
  noteOwners: optional(entries(v.strictObject({anchorPrefix: v.string(), definitionIndex: v.number()}))),
  noteBacklinks: optional(entries(v.array(v.strictObject({targetId: v.string(), label: v.string()}))))
});

const readerTextSchema = v.strictObject({
  templates: entries(preparedTextTemplateSchema),
  notebook: v.strictObject({
    marks: textMarksSchema,
    citations: v.array(v.strictObject({number: v.number(), source: sourceRecordSchema})),
    referenceProblems: v.array(readerProblemSchema)
  })
});

const programSchema = v.strictObject({
  cells: runCellsSchema,
  moduleUrlByPackage: entries(v.string()),
  imports: v.optional(readerImportsSchema)
});

const runSourcesSchema = entries(v.strictObject({source: v.string(), expressions: v.array(v.string())}));

const storedBuildSchema = v.strictObject({
  version: v.literal(READER_BUILD_VERSION),
  notebook: v.string(),
  program: programSchema,
  text: readerTextSchema,
  sources: runSourcesSchema,
  problems: entries(v.array(readerProblemSchema))
});

/*
 * Helpers.
 */

/** The value a host stores for `source`, prepared from the notebook whose file text is `notebookText`. */
export function writeReaderBuild(source: NotebookReaderSource, notebookText: string): StoredReaderBuild {
  return {
    version: READER_BUILD_VERSION,
    notebook: notebookText,
    program: writePlain(source.program),
    text: writeKeepingKeys(source.text),
    sources: writeKeepingKeys(source.sources),
    problems: writeKeepingKeys(source.problems)
  };
}

/**
 * Reads a stored build of the notebook whose reviewed file text is `expectedText`: the reader's source,
 * or why it can't be shown. A build of other text, one that doesn't hold together, or one in no shape
 * this reader knows is malformed, and one a newer Typerion wrote is newer. It never throws.
 */
export function readReaderBuild(stored: unknown, expectedText: string): ReaderBuildReading {
  const version = v.safeParse(versionSchema, stored);
  if (!version.success) {
    return MALFORMED;
  }
  if (version.output.version > READER_BUILD_VERSION) {
    return NEWER;
  }
  const parsed = v.safeParse(storedBuildSchema, stored);
  if (!parsed.success || parsed.output.notebook !== expectedText) {
    return MALFORMED;
  }
  const {notebook: text, version: _version, ...parts} = parsed.output;
  const notebook = readNotebookFile(text).notebook;
  if (notebook === undefined || !checkBelongsToNotebook(notebook, parts)) {
    return MALFORMED;
  }
  return {kind: 'read', source: {page: readReaderPage(notebook), ...parts}};
}

/**
 * Whether a build's parts are of `notebook`: each program cell is one of its cells, once, in that cell's
 * language; each cell that runs outside JavaScript has a program cell; and its prose, sources and
 * problems name only its cells.
 */
function checkBelongsToNotebook(notebook: Notebook, parts: Omit<NotebookReaderSource, 'page'>): boolean {
  const languages = new Map(
    notebook.cells.map(cell => [cell.name, RUN_LANGUAGES[cell.language] ?? 'javascript'])
  );
  const programNames = parts.program.cells.map(cell => cell.name);
  if (new Set(programNames).size !== programNames.length) {
    return false;
  }
  const hasProgramCellsOfNotebook = parts.program.cells.every(
    cell => languages.get(cell.name) === readRunLanguage(cell)
  );
  const hasEveryNativeCell = [...languages].every(
    ([name, language]) => language === 'javascript' || programNames.includes(name)
  );
  const named = [...parts.text.templates.keys(), ...parts.sources.keys(), ...parts.problems.keys()];
  return hasProgramCellsOfNotebook && hasEveryNativeCell && named.every(name => languages.has(name));
}

function readRunLanguage(cell: RunCell): RunLanguage {
  return 'language' in cell ? cell.language : 'javascript';
}

/** Plain JSON of `value`, with each `Map` as its entries and a key with no value left out. */
function writePlain<T>(value: T): never {
  return JSON.parse(
    JSON.stringify(value, (_key, inner: unknown) => (inner instanceof Map ? [...inner] : inner))
  ) as never;
}

/** Plain JSON of `value`, with each `Map` as its entries and a key with no value kept as `null`. */
function writeKeepingKeys<T>(value: T): never {
  return JSON.parse(
    JSON.stringify(value, (_key, inner: unknown) => {
      if (inner === undefined) {
        return null;
      }
      return inner instanceof Map ? [...inner] : inner;
    })
  ) as never;
}
