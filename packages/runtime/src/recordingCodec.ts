import {computeTextSha256} from '@typerionlabs/format/hash';
import * as v from 'valibot';

import {MAX_FIGURE_ASSET_LENGTH, readRecordedFigure} from '#/lib/recordedFigure.ts';
import type {DeferredRecordedFigure, RecordedFigureValue} from '#/schemas/displays.ts';
import type {RecordedNativeDrawing} from '#/schemas/recordedAssets.ts';
import {
  RECORDED_VIEW_VERSION,
  recordedCellSnapshotSchema,
  serializedRecordedViewSchema
} from '#/schemas/recording.ts';
import type {
  RecordedCellSnapshot,
  RecordedViewIdentity,
  RecordedViewReading,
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

const NO_TABLES: ReadonlyMap<string, string> = new Map();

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
      if (display.kind === 'figure') {
        throw new Error(
          `Recorded cell ${JSON.stringify(name)} holds a figure by hash, with no drawing to keep.`
        );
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
      omitted: snapshot.omitted,
      unfinishedOutputs: snapshot.unfinishedOutputs,
      images: snapshot.images
    },
    assets
  };
}

/**
 * Refuses a view of other source, or an incomplete one, before reading any figure assets. A view
 * measured with other frames reads, and says so. A table keeps the hash of its whole table, whose file a
 * reader fetches only when it first queries the table. `figures` holds each figure `inline`, drawing and
 * all, or leaves it `by-hash` with only the data shown around it, for the page to load its drawing as
 * the figure nears the screen. Every figure file is read and checked either way.
 * @sideEffect Reads content-addressed JSON through the caller's storage callback.
 */
export async function readRecordedView(
  manifest: unknown,
  identity: RecordedViewIdentity,
  readAsset: (hash: string) => Promise<string | undefined>,
  figures: 'inline' | 'by-hash' = 'inline'
): Promise<RecordedViewReading> {
  checkManifestPartition(manifest, identity);
  const parsed = v.safeParse(serializedRecordedViewSchema, manifest, {abortEarly: true});
  if (!parsed.success) {
    throw new Error(`Invalid recorded view: ${parsed.issues[0].message}`);
  }
  for (const cellName of parsed.output.unfinishedOutputs ?? []) {
    if (!identity.cellNames.has(cellName)) {
      throw new Error('Unknown unfinished output cell name.');
    }
  }
  const frames = parsed.output.frameCssHash === identity.frameCssHash ? 'current' : 'other';
  const assets = new Map<string, Promise<RecordedFigureValue>>();
  const cells = await Promise.all(
    parsed.output.cells.map(async ([name, cell]): Promise<readonly [string, RecordedCellSnapshot]> => {
      if (cell.viewImage !== undefined) {
        const pending = assets.get(cell.viewImage.hash) ?? readFigureAsset(cell.viewImage.hash, readAsset);
        assets.set(cell.viewImage.hash, pending);
        const image = await pending;
        if (image.kind !== 'svg') {
          throw new Error('A saved view image must be an SVG.');
        }
      }
      if (cell.status !== 'finished') {
        return [name, cell];
      }
      const display = cell.display;
      if (display === undefined || display.kind === 'table') {
        return [name, {...cell, display}];
      }
      const figure = assets.get(display.hash) ?? readFigureAsset(display.hash, readAsset);
      assets.set(display.hash, figure);
      const drawing = await figure;
      if (display.native !== undefined) {
        await readNativeDrawingAssets(display.native, assets, readAsset);
      }
      return [
        name,
        {
          ...cell,
          display: computeShownFigure(
            display.hash,
            drawing,
            figures,
            display.image,
            computeNativeAdmission(display.native, frames)
          )
        }
      ];
    })
  );
  const {version, notebookHash, frameCssHash, omitted, unfinishedOutputs, images} = parsed.output;
  return {
    snapshot: {
      version,
      notebookHash,
      frameCssHash,
      cells: new Map(cells),
      omitted: omitted.filter(name => identity.expectedCellNames?.has(name) ?? true),
      unfinishedOutputs,
      images
    },
    frames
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
  checkExpectedNames(identity.expectedCellNames ?? identity.cellNames, seen);
}

function checkExpectedNames(expected: ReadonlySet<string>, seen: ReadonlySet<string>): void {
  for (const name of expected) {
    if (!seen.has(name)) {
      throw new Error('Incomplete recorded view cell partition.');
    }
  }
}

function checkManifestIdentity(manifest: object, identity: RecordedViewIdentity): void {
  if (!('version' in manifest) || manifest.version !== RECORDED_VIEW_VERSION) {
    throw new Error('Unsupported recorded view version.');
  }
  if (!('notebookHash' in manifest) || manifest.notebookHash !== identity.notebookHash) {
    throw new Error('Stale recorded view notebook identity.');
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
    manifest.cells.length + manifest.omitted.length > expectedCount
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
  return readRecordedFigure(hash, json);
}

/** @sideEffect Reads and verifies each deduplicated appearance before accepting its record. */
async function readNativeDrawingAssets(
  native: RecordedNativeDrawing,
  assets: Map<string, Promise<RecordedFigureValue>>,
  readAsset: ReadAsset
): Promise<void> {
  for (const hash of new Set(Object.values(native.appearances ?? {}))) {
    const drawing = assets.get(hash) ?? readFigureAsset(hash, readAsset);
    assets.set(hash, drawing);
    if ((await drawing).kind !== 'svg') {
      throw new Error('A recorded native drawing appearance must be an SVG figure asset.');
    }
  }
}

function computeShownFigure(
  hash: string,
  figure: RecordedFigureValue,
  figures: 'inline' | 'by-hash',
  image: DeferredRecordedFigure['image'],
  native: DeferredRecordedFigure['native']
): RecordedFigureValue | DeferredRecordedFigure {
  if (figures === 'inline') {
    return figure;
  }
  if (native !== undefined) {
    return {kind: 'figure', hash, image, native, data: figure.data, dataError: figure.dataError};
  }
  if (image !== undefined) {
    return {kind: 'figure', hash, image, data: figure.data, dataError: figure.dataError};
  }
  return {kind: 'figure', hash, data: figure.data, dataError: figure.dataError};
}

function computeNativeAdmission(
  native: DeferredRecordedFigure['native'],
  frames: RecordedViewReading['frames']
): DeferredRecordedFigure['native'] {
  if (frames === 'current' || native?.eligibility.isEligible !== true) {
    return native;
  }
  return {...native, eligibility: {isEligible: false, reason: 'drawing-mismatch'}};
}
