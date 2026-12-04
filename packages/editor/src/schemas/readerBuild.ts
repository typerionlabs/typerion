/*
 * A reader build as a host stores it: a plain value it can write as JSON and read back, and the one
 * function that reads it, so a host carries no defaults of its own for an older or newer build.
 */

import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {prepareTextHeadings} from '@typerionlabs/format/heading-preparation';
import {LANGUAGES, type RuntimeLanguage} from '@typerionlabs/format/languages';
import {computeRecordedFrameCssHash, computeRecordedSourceHash} from '@typerionlabs/format/recording';
import {sourceRecordSchema} from '@typerionlabs/format/schemas';
import type {RunCell} from '@typerionlabs/runtime';
import type {
  RecordedCellSnapshot,
  RecordedViewIdentity,
  RecordedViewSnapshot
} from '@typerionlabs/runtime/recording';
import {readerImportsSchema, runCellsSchema} from '@typerionlabs/runtime/schemas';
import * as v from 'valibot';

import {NEWER_PAGE, readReaderPage, UNREADABLE_PAGE} from '#/readerPage.ts';
import type {NotebookReaderSource, ReaderTemplate} from '#/types/reader.ts';

/*
 * Types.
 */

/** What reading a stored build gives: the build, or why it can't be shown, in a reader's words. */
export type ReaderBuildReading =
  | {
      readonly kind: 'read';
      readonly source: NotebookReaderSource;
      /**
       * The hashes a record of this build's page is filed under, of its source and of the frames'
       * styles, from a host that can record it.
       */
      readonly recording?: Pick<RecordedViewIdentity, 'notebookHash' | 'frameCssHash'>;
      /** The page's recorded first render, which its host has read against `recording`. */
      readonly record?: ReaderBuildRecord;
    }
  | {readonly kind: 'newer'; readonly message: string}
  | {readonly kind: 'malformed'; readonly message: string};

/**
 * A record as a host's server hands it to its page, read and checked: its cells as entries, since a
 * page's serializer carries plain values.
 */
export type ReaderBuildRecord = Omit<RecordedViewSnapshot, 'cells'> & {
  readonly cells: readonly (readonly [string, RecordedCellSnapshot])[];
};

/** A build as it's stored: the notebook as its file text, and the prepared parts, already plain JSON. */
export type StoredReaderBuild = {
  readonly version: typeof READER_BUILD_VERSION;
  readonly notebook: string;
} & Omit<NotebookReaderSource, 'page'>;

/** The language a cell runs in, which its program cell must run in too. */
type RunLanguage = Exclude<RuntimeLanguage, typeof LANGUAGES.ts.runtimeName> | 'javascript';

/*
 * Constants.
 */

/**
 * Starts at 4: versions 1 to 3 were this build stored whole, before core owned its shape. Never renumber
 * it. Raise it when a stored field is removed, renamed or retyped, or one is added with no meaning when
 * absent.
 */
export const READER_BUILD_VERSION = 4;

/** The name a record's source hash files a build's captured imports under. */
const BUILD_IMPORTS = 'typerion:build-imports';

const NEWER: ReaderBuildReading = {kind: 'newer', message: NEWER_PAGE};

const MALFORMED: ReaderBuildReading = {kind: 'malformed', message: UNREADABLE_PAGE};

/*
 * Schemas.
 */

const versionSchema = v.object({version: v.pipe(v.number(), v.integer())});

/**
 * A record of `schema` values that keeps every own key. Valibot's `v.record` silently drops the keys
 * `constructor`, `prototype` and `__proto__`, so a cell named `constructor` would vanish from a build
 * without an error. Use this for any record keyed by a cell name or an author's key, never `v.record`.
 * It reads as an object with no prototype, so a lookup finds only its own keys.
 */
function recordOf<const Schema extends v.GenericSchema>(schema: Schema) {
  return v.pipe(
    v.custom<Readonly<Record<string, unknown>>>(checkIsPlainObject, 'is not an object.'),
    v.transform(input => new Map(Object.entries(input))),
    v.map(v.string(), schema),
    v.transform(entries => {
      const record: Record<string, v.InferOutput<Schema>> = Object.create(null);
      for (const [key, value] of entries) {
        record[key] = value;
      }
      return record as Readonly<Record<string, v.InferOutput<Schema>>>;
    })
  );
}

const textValueKeySchema = v.strictObject({expression: v.string(), occurrence: v.number()});

const partsSchema = v.array(v.union([v.string(), textValueKeySchema]));

const mathDrawingSchema = v.strictObject({
  html: v.string(),
  expressions: v.array(textValueKeySchema),
  valuePrefix: v.string()
});

const readerSlotSchema = v.union([
  v.strictObject({value: textValueKeySchema}),
  v.strictObject({citations: v.array(v.strictObject({key: v.string(), locator: v.optional(v.string())}))}),
  v.strictObject({noteReference: v.string(), occurrence: v.number()}),
  v.strictObject({
    attribute: v.strictObject({name: v.picklist(['href', 'src', 'alt', 'title']), parts: partsSchema})
  }),
  v.strictObject({
    diagram: v.strictObject({
      language: v.picklist(['mermaid', 'dot']),
      parts: partsSchema,
      problem: v.optional(v.string())
    })
  }),
  v.strictObject({formula: mathDrawingSchema, isStale: v.boolean(), problem: v.optional(v.string())}),
  v.strictObject({formulaError: v.string()})
]);

const readerTemplateSchema = v.strictObject({
  source: v.string(),
  html: v.string(),
  slots: v.array(readerSlotSchema),
  marks: v.array(
    v.strictObject({
      kind: v.literal('note-reference'),
      id: v.string(),
      occurrence: v.number(),
      withinNote: v.optional(v.number())
    })
  ),
  notes: v.array(v.strictObject({id: v.string(), html: v.string()}))
});

const readerProblemSchema = v.strictObject({
  from: v.number(),
  line: v.number(),
  column: v.number(),
  message: v.string(),
  code: v.optional(v.string())
});

const readerMarksSchema = v.strictObject({
  citations: recordOf(v.number()),
  notes: recordOf(v.number()),
  idPrefix: v.optional(v.string()),
  noteOwners: v.optional(recordOf(v.strictObject({anchorPrefix: v.string(), definitionIndex: v.number()}))),
  noteBacklinks: v.optional(recordOf(v.array(v.strictObject({targetId: v.string(), label: v.string()}))))
});

const readerTextSchema = v.strictObject({
  templates: recordOf(readerTemplateSchema),
  notebook: v.strictObject({
    marks: readerMarksSchema,
    citations: v.array(v.strictObject({number: v.number(), source: sourceRecordSchema})),
    referenceProblems: v.array(readerProblemSchema)
  })
});

const programSchema = v.strictObject({
  // A build never restores a reader's controls, and their snapshots aren't plain JSON.
  cells: v.pipe(
    runCellsSchema,
    v.check(cells => cells.every(cell => !('kind' in cell)), 'contains only executable cells.'),
    v.check(cells => cells.every(cell => !('restoreControls' in cell)), 'restores no controls.')
  ),
  moduleUrlByPackage: recordOf(v.string()),
  imports: v.optional(readerImportsSchema)
});

const storedBuildSchema = v.strictObject({
  version: v.literal(READER_BUILD_VERSION),
  notebook: v.string(),
  program: programSchema,
  text: readerTextSchema,
  sources: recordOf(v.strictObject({expressions: v.array(v.string())})),
  problems: recordOf(v.array(readerProblemSchema))
});

/*
 * Helpers.
 */

/** The value a host stores for `source`, prepared from the notebook whose file text is `notebookText`. */
export function writeReaderBuild(source: NotebookReaderSource, notebookText: string): StoredReaderBuild {
  const {program, text, sources, problems} = source;
  return {version: READER_BUILD_VERSION, notebook: notebookText, program, text, sources, problems};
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
  const usedHeadings = new Set<string>();
  const templates = Object.create(null) as Record<string, ReaderTemplate>;
  for (const cell of notebook.cells) {
    const template = parts.text.templates[cell.name];
    if (template === undefined) {
      continue;
    }
    const prepared = prepareTextHeadings(template, usedHeadings);
    templates[cell.name] = {...template, html: prepared.html, notes: prepared.notes};
  }
  return {
    kind: 'read',
    source: {
      page: readReaderPage(notebook),
      ...parts,
      text: {...parts.text, templates}
    }
  };
}

/**
 * The hashes a record of a read build's page is filed under: of its notebook, whose file text is
 * `notebookText`, and of the frames' pages as `framePagesText` holds them. The build's captured imports
 * stand for the notebooks it imports, since they change when any of them does.
 * @throws When `notebookText` isn't a notebook file, which a read build's text always is.
 */
export async function computeReaderBuildRecording(
  source: NotebookReaderSource,
  notebookText: string,
  framePagesText: string
): Promise<Pick<RecordedViewIdentity, 'notebookHash' | 'frameCssHash'>> {
  const notebook = readNotebookFile(notebookText).notebook;
  if (notebook === undefined) {
    throw new Error("A read build's text isn't a notebook file.");
  }
  const imports = new Map([[BUILD_IMPORTS, JSON.stringify(source.program.imports ?? null)]]);
  const [notebookHash, frameCssHash] = await Promise.all([
    computeRecordedSourceHash(notebook, imports),
    computeRecordedFrameCssHash(framePagesText)
  ]);
  return {notebookHash, frameCssHash};
}

/**
 * Whether a build's parts are of `notebook`: each program cell is one of its cells, once, in that cell's
 * language; each cell that runs outside JavaScript has a program cell; and its prose, sources and
 * problems name only its cells.
 */
function checkBelongsToNotebook(notebook: Notebook, parts: Omit<NotebookReaderSource, 'page'>): boolean {
  const languages = new Map(
    notebook.cells.map(cell => [cell.name, readStoredRunLanguage(LANGUAGES[cell.language].runtimeName)])
  );
  const programNames = parts.program.cells.map(cell => cell.name);
  if (new Set(programNames).size !== programNames.length) {
    return false;
  }
  const hasProgramCellsOfNotebook = parts.program.cells.every(
    cell => languages.get(cell.name) === readRunLanguage(cell)
  );
  const hasEveryNativeCell = [...languages].every(([name, language]) => {
    switch (language) {
      case 'javascript':
        return true;
      case 'python':
      case 'r':
      case 'lua':
      case 'sql':
        return programNames.includes(name);
      default:
        throw new Error(`Unknown program language: ${String(language satisfies never)}`);
    }
  });
  const named = [
    ...Object.keys(parts.text.templates),
    ...Object.keys(parts.sources),
    ...Object.keys(parts.problems)
  ];
  return hasProgramCellsOfNotebook && hasEveryNativeCell && named.every(name => languages.has(name));
}

function readStoredRunLanguage(language: RuntimeLanguage): RunLanguage {
  switch (language) {
    case 'typescript':
      return 'javascript';
    case 'python':
    case 'r':
    case 'lua':
    case 'sql':
      return language;
    default:
      throw new Error(`Unknown runtime language: ${String(language satisfies never)}`);
  }
}

function readRunLanguage(cell: RunCell): RunLanguage {
  return 'language' in cell ? cell.language : 'javascript';
}

function checkIsPlainObject(input: unknown): boolean {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(input);
  return prototype === Object.prototype || prototype === null;
}
