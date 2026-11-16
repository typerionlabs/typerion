import {computeTextSha256} from '@typerionlabs/format/hash';
import * as v from 'valibot';

import {recordedFigureValueSchema} from '#/schemas/displays.ts';
import type {RecordedFigureValue} from '#/schemas/displays.ts';
import {
  FIGURE_CAPS,
  MAX_CHART_MARKS,
  MAX_MARK_LINES,
  MAX_MARKS_TEXT_LENGTH,
  MAX_TEXT_LENGTH
} from '#/schemas/limits.ts';
import {
  RECORDED_VIEW_VERSION,
  recordedCellSnapshotSchema,
  serializedRecordedViewSchema
} from '#/schemas/recording.ts';
import type {
  RecordedCellSnapshot,
  RecordedViewIdentity,
  RecordedViewSnapshot,
  SerializedRecordedView
} from '#/schemas/recording.ts';
import {MAX_RECORDED_TABLE_LENGTH} from '#/schemas/tables.ts';

/*
 * Types.
 */

type ReadAsset = (hash: string) => Promise<string | undefined>;

/*
 * Constants.
 */

// A UTF-16 code unit needs at most six JSON characters, including a lone surrogate's escape.
const MAX_JSON_ESCAPE_LENGTH = 6;

/** The longest a finite number's JSON is. */
const LONGEST_NUMBER = -2.2250738585072014e-308;

/** The longest JSON one mark takes, past its lines' text, and the comma after it. */
const MAX_MARK_FRAME_LENGTH =
  JSON.stringify({
    x: LONGEST_NUMBER,
    y: LONGEST_NUMBER,
    lines: Array.from({length: MAX_MARK_LINES}, () => ''),
    box: [LONGEST_NUMBER, LONGEST_NUMBER, LONGEST_NUMBER, LONGEST_NUMBER]
  }).length + 1;

const MAX_MARKS_LENGTH =
  JSON.stringify({marks: []}).length +
  MAX_CHART_MARKS * MAX_MARK_FRAME_LENGTH +
  MAX_MARKS_TEXT_LENGTH * MAX_JSON_ESCAPE_LENGTH;

// Version, alt text, ink, grid and the data error can each hold bounded text.
const MAX_PLOTLY_TEXT_FIELDS = 5;

const MAX_PLOTLY_DRAWING_LENGTH =
  (FIGURE_CAPS.plotly.length + MAX_PLOTLY_TEXT_FIELDS * MAX_TEXT_LENGTH) * MAX_JSON_ESCAPE_LENGTH +
  JSON.stringify({
    kind: 'plotly',
    figureJson: '',
    plotlyVersion: '',
    alt: '',
    inkColors: {ink: '', grid: ''},
    dataError: ''
  }).length;

const NO_TABLES: ReadonlyMap<string, string> = new Map();

/** Bounds the whole recorded figure asset, including its data, before hashing or parsing it. */
export const MAX_FIGURE_ASSET_LENGTH = Math.max(
  FIGURE_CAPS.svg.length * MAX_JSON_ESCAPE_LENGTH +
    JSON.stringify({kind: 'svg', markup: ''}).length +
    MAX_MARKS_LENGTH,
  FIGURE_CAPS['vega-lite'].length * MAX_JSON_ESCAPE_LENGTH +
    JSON.stringify({kind: 'vega-lite', specJson: ''}).length,
  MAX_PLOTLY_DRAWING_LENGTH
);

/**
 * Stores actual figures separately. A table keeps its observed first page, and its whole table too when
 * `tables` holds that cell's recorded JSON text, as a file a reader fetches on its first query.
 */
export async function serializeRecordedView(
  snapshot: RecordedViewSnapshot,
  tables: ReadonlyMap<string, string> = NO_TABLES
): Promise<{
  readonly manifest: SerializedRecordedView;
  readonly assets: ReadonlyMap<string, string>;
}> {
  const assets = new Map<string, string>();
  const hashes = new Map<string, Promise<string>>();
  /** @sideEffect Adds `json` to the record's files once, by its hash. */
  const keepAsset = async (json: string): Promise<string> => {
    const hashPromise = hashes.get(json) ?? computeTextSha256(json);
    hashes.set(json, hashPromise);
    const hash = await hashPromise;
    assets.set(hash, json);
    return hash;
  };
  const cells = await Promise.all(
    Array.from(snapshot.cells, async ([name, value]): Promise<SerializedRecordedView['cells'][number]> => {
      const parsed = v.safeParse(recordedCellSnapshotSchema, value, {abortEarly: true});
      if (!parsed.success) {
        throw new Error(`Invalid recorded cell ${JSON.stringify(name)}: ${parsed.issues[0].message}`);
      }
      const cell = parsed.output;
      if (cell.status !== 'finished') {
        return [name, cell];
      }
      const display = cell.display;
      if (display === undefined) {
        return [name, {...cell, display}];
      }
      if (display.kind === 'table') {
        const table = tables.get(name);
        if (table === undefined) {
          return [name, {...cell, display}];
        }
        if (table.length > MAX_RECORDED_TABLE_LENGTH) {
          throw new Error(`Recorded table for cell ${JSON.stringify(name)} is longer than a record keeps.`);
        }
        return [name, {...cell, display: {...display, whole: await keepAsset(table)}}];
      }
      const json = JSON.stringify(display);
      if (json.length > MAX_FIGURE_ASSET_LENGTH) {
        throw new Error(
          `Recorded figure for cell ${JSON.stringify(name)} exceeds the figure JSON length limit.`
        );
      }
      const hash = await keepAsset(json);
      return [name, {...cell, display: {kind: 'figure', hash}}];
    })
  );
  return {
    manifest: {
      version: snapshot.version,
      notebookHash: snapshot.notebookHash,
      frameCssHash: snapshot.frameCssHash,
      cells,
      omitted: snapshot.omitted
    },
    assets
  };
}

/**
 * Refuses a stale or incomplete view before reading any figure assets. A table keeps the hash of its
 * whole table, whose file a reader fetches only when it first queries the table.
 * @sideEffect Reads content-addressed JSON through the caller's storage callback.
 */
export async function readRecordedView(
  manifest: unknown,
  identity: RecordedViewIdentity,
  readAsset: (hash: string) => Promise<string | undefined>
): Promise<RecordedViewSnapshot> {
  checkManifestPartition(manifest, identity);
  const parsed = v.safeParse(serializedRecordedViewSchema, manifest, {abortEarly: true});
  if (!parsed.success) {
    throw new Error(`Invalid recorded view: ${parsed.issues[0].message}`);
  }
  const figures = new Map<string, Promise<RecordedFigureValue>>();
  const cells = await Promise.all(
    parsed.output.cells.map(async ([name, cell]): Promise<readonly [string, RecordedCellSnapshot]> => {
      if (cell.status !== 'finished') {
        return [name, cell];
      }
      const display = cell.display;
      if (display === undefined || display.kind === 'table') {
        return [name, {...cell, display}];
      }
      const figure = figures.get(display.hash) ?? readFigureAsset(display.hash, readAsset);
      figures.set(display.hash, figure);
      return [name, {...cell, display: await figure}];
    })
  );
  return {
    version: parsed.output.version,
    notebookHash: parsed.output.notebookHash,
    frameCssHash: parsed.output.frameCssHash,
    cells: new Map(cells),
    omitted: parsed.output.omitted
  };
}

/*
 * Helpers.
 */

// Names and counts precede schema traversal so a rejected cell's body is never visited.
function checkManifestPartition(manifest: unknown, identity: RecordedViewIdentity): void {
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    throw new Error('Invalid recorded view manifest.');
  }
  checkManifestIdentity(manifest, identity);
  checkPartitionShape(manifest, identity.cellNames.size);
  const seen = new Set<string>();
  for (const tuple of manifest.cells) {
    if (!Array.isArray(tuple) || tuple.length !== 2) {
      throw new Error('Invalid recorded view cell tuple.');
    }
    checkPartitionName(tuple[0], identity, seen);
  }
  for (const name of manifest.omitted) {
    checkPartitionName(name, identity, seen);
  }
}

function checkManifestIdentity(manifest: object, identity: RecordedViewIdentity): void {
  if (!('version' in manifest) || manifest.version !== RECORDED_VIEW_VERSION) {
    throw new Error('Unsupported recorded view version.');
  }
  if (!('notebookHash' in manifest) || manifest.notebookHash !== identity.notebookHash) {
    throw new Error('Stale recorded view notebook identity.');
  }
  if (!('frameCssHash' in manifest) || manifest.frameCssHash !== identity.frameCssHash) {
    throw new Error('Stale recorded view frame CSS identity.');
  }
}

function checkPartitionShape(
  manifest: object,
  expectedCount: number
): asserts manifest is {readonly cells: readonly unknown[]; readonly omitted: readonly unknown[]} {
  if (
    !('cells' in manifest) ||
    !Array.isArray(manifest.cells) ||
    !('omitted' in manifest) ||
    !Array.isArray(manifest.omitted) ||
    manifest.cells.length > expectedCount ||
    manifest.omitted.length > expectedCount ||
    manifest.cells.length + manifest.omitted.length !== expectedCount
  ) {
    throw new Error('Invalid recorded view cell partition lengths.');
  }
}

/** @sideEffect Adds each admitted name to the partition's unique-name set. */
function checkPartitionName(name: unknown, identity: RecordedViewIdentity, seen: Set<string>): void {
  if (typeof name !== 'string' || !identity.cellNames.has(name)) {
    throw new Error('Unknown recorded view cell name.');
  }
  if (seen.has(name)) {
    throw new Error('Duplicate recorded view cell name in captured/omitted partition.');
  }
  seen.add(name);
}

/** @sideEffect Reads actual figure JSON through the caller's storage callback. */
async function readFigureAsset(hash: string, readAsset: ReadAsset): Promise<RecordedFigureValue> {
  const json = await readAsset(hash);
  if (json === undefined) {
    throw new Error(`Missing recorded figure asset ${hash}.`);
  }
  if (typeof json !== 'string' || json.length > MAX_FIGURE_ASSET_LENGTH) {
    throw new Error(`Recorded figure asset ${hash} exceeds the figure JSON length limit.`);
  }
  if ((await computeTextSha256(json)) !== hash) {
    throw new Error(`Recorded figure asset ${hash} has a SHA-256 mismatch.`);
  }
  const value: unknown = parseFigureJson(json, hash);
  const parsed = v.safeParse(recordedFigureValueSchema, value, {abortEarly: true});
  if (!parsed.success) {
    throw new Error(`Invalid recorded figure asset ${hash}: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

function parseFigureJson(json: string, hash: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    throw new Error(`Invalid JSON in recorded figure asset ${hash}.`);
  }
}
