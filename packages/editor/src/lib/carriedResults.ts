/*
 * The results a copy carries from the record of the notebook it copied: each cell's recorded result, with
 * the figure files and saved pictures it names. They stay in this browser only, beside the copy, and
 * show while the copy is as it was copied, until its own runs replace them. Files are kept by their hash,
 * so copies of one page share them.
 */

import type {Cell} from '@typerionlabs/format';
import {recordedCellSnapshotSchema} from '@typerionlabs/runtime/recording';
import type {RecordedCellSnapshot, RecordedViewSnapshot} from '@typerionlabs/runtime/recording';
import * as v from 'valibot';

import {readLocal, writeLocal} from '#/lib/localStorage.ts';
import {createRecordedFigureLoader} from '#/recordedFigures.ts';
import type {LoadRecordedFigure, ReadRecordedFigure} from '#/recordedFigures.ts';
import {readRecordedRun} from '#/recordedRun.ts';
import {checkAreSameSources, readResultSources} from '#/resultFreshness.ts';
import type {NotebookRun} from '#/runStates.ts';
import type {ArticleText} from '#/types/reader.ts';

/*
 * Types.
 */

/** A record's cells as a host hands them to its page: entries, since its serializer carries plain values. */
export type CarriedRecord = {readonly cells: readonly (readonly [string, RecordedCellSnapshot])[]};

/** What a copy carried, read back: its record, the result sources it was made from, and its files. */
export type CarriedResults = {
  readonly record: Pick<RecordedViewSnapshot, 'cells'>;
  readonly sources: ReadonlyMap<string, string>;
  readonly pictureURL: (hash: string) => string | undefined;
  readonly readFigure: ReadRecordedFigure;
};

/** A copy's carried results as its editor starts from them, all `undefined` for a notebook with none. */
export type CarriedRun = {
  readonly run: NotebookRun | undefined;
  readonly loadFigure: LoadRecordedFigure | undefined;
  /** The result source of each cell as copied, which a carried result was made from. */
  readonly sources: ReadonlyMap<string, string> | undefined;
};

/** One copy's stored entry, beside the files it names. */
type StoredCopy = v.InferOutput<typeof storedCopySchema>;

/** A saved picture as it's kept. */
type StoredPicture = v.InferOutput<typeof pictureFileSchema>;

/** A file a copy keeps: a figure's text, or a saved picture. */
type StoredFile = string | StoredPicture;

/*
 * Constants.
 */

/** Its own database, so carrying never upgrades the drafts' one. */
const DATABASE_NAME = 'typerion-carried-results';
const DATABASE_VERSION = 1;
const COPIES_STORE = 'copies';
const FILES_STORE = 'files';

/**
 * The copies this browser keeps results for, newest last, read without opening the database, so a
 * notebook that carries none opens without waiting on it.
 */
const INDEX_KEY = 'typerion:carried-results';

/** The newest copies keep their results. An older copy runs as any notebook does. */
const MAX_COPIES = 20;

/** What a notebook that carries nothing starts from: its own runs alone. */
export const NOT_CARRIED: CarriedRun = {run: undefined, loadFigure: undefined, sources: undefined};

/**
 * This page's carried results, by copy, so a copy opens on them without reading the database again. A
 * copy is named by its notebook id alone, which no other notebook shares, so a copy moved to another store
 * keeps them.
 */
const carriedInPage = new Map<string, CarriedResults>();

/*
 * Schemas.
 */

const storedCopySchema = v.strictObject({
  cells: v.array(v.strictTuple([v.string(), recordedCellSnapshotSchema])),
  sources: v.array(v.strictTuple([v.string(), v.string()])),
  files: v.array(v.string())
});

const indexSchema = v.array(v.string());

const figureFileSchema = v.string();

/** A picture's bytes rather than a `Blob`, which WebKit refuses to keep in a private window's database. */
const pictureFileSchema = v.strictObject({
  type: v.pipe(v.string(), v.startsWith('image/')),
  bytes: v.instance(ArrayBuffer)
});

/*
 * Helpers.
 */

/**
 * Keeps the results `record` holds for the copy `notebookId`, with every file they
 * name. A cell whose files can't be had carries nothing, and runs as it would have. Carrying never fails
 * the copy.
 * @sideEffect Fetches the record's files, and writes IndexedDB and `localStorage`.
 */
export async function keepCarriedResults(copy: {
  readonly notebookId: string;
  readonly cells: readonly Cell[];
  readonly record: CarriedRecord;
  readonly readFigure: ReadRecordedFigure | undefined;
  readonly pictureURL: ((hash: string) => string | undefined) | undefined;
}): Promise<void> {
  try {
    const names = new Set(copy.cells.map(cell => cell.name));
    const figures = new Map<string, Promise<string | undefined>>();
    const pictures = new Map<string, Promise<StoredPicture | undefined>>();
    const readFigure = (hash: string): Promise<string | undefined> => {
      const read = figures.get(hash) ?? readFigureFile(copy.readFigure, hash);
      figures.set(hash, read);
      return read;
    };
    const readPicture = (hash: string): Promise<StoredPicture | undefined> => {
      const read = pictures.get(hash) ?? fetchPicture(copy.pictureURL?.(hash));
      pictures.set(hash, read);
      return read;
    };
    const candidates = copy.record.cells.filter(([name]) => names.has(name));
    const kept = await Promise.all(
      candidates.map(async ([name, snapshot]) => {
        const needs = listCellFiles(snapshot);
        const files = await Promise.all([
          ...needs.figures.map(readFigure),
          ...needs.pictures.map(readPicture)
        ]);
        return files.every(file => file !== undefined) ? ([name, snapshot] as const) : undefined;
      })
    );
    const cells = kept.filter(entry => entry !== undefined);
    if (cells.length === 0) {
      return;
    }
    const files = new Map<string, StoredFile>();
    for (const [, snapshot] of cells) {
      const needs = listCellFiles(snapshot);
      for (const hash of needs.figures) {
        files.set(computeFigureKey(hash), (await figures.get(hash))!);
      }
      for (const hash of needs.pictures) {
        files.set(computePictureKey(hash), (await pictures.get(hash))!);
      }
    }
    const stored: StoredCopy = {
      cells: cells.map(([name, snapshot]) => [name, snapshot]),
      sources: [...readResultSources(copy.cells)],
      files: [...files.keys()]
    };
    carriedInPage.set(copy.notebookId, computeCarriedResults(stored, files));
    await writeCarriedCopy(copy.notebookId, stored, files);
  } catch (error) {
    console.error("A copy's results couldn't be kept, so it runs as any notebook does.", error);
  }
}

/**
 * The results the copy `notebookId` carries when this page already knows them, `'none'` when this
 * browser keeps none for it, or `'unknown'` while only the database can say.
 * @sideEffect Reads `localStorage`.
 */
export function readKnownCarriedResults(notebookId: string): CarriedResults | 'none' | 'unknown' {
  const known = carriedInPage.get(notebookId);
  if (known !== undefined) {
    return known;
  }
  return readIndex().includes(notebookId) ? 'unknown' : 'none';
}

/**
 * The results the copy `notebookId` carries, read from the database, or `'none'`.
 * @sideEffect Reads IndexedDB.
 */
export async function loadCarriedResults(notebookId: string): Promise<CarriedResults | 'none'> {
  try {
    const database = await openDatabase();
    try {
      const transaction = database.transaction([COPIES_STORE, FILES_STORE], 'readonly');
      const parsed = v.safeParse(
        storedCopySchema,
        await requestValue(transaction.objectStore(COPIES_STORE).get(notebookId))
      );
      if (!parsed.success) {
        return 'none';
      }
      const files = new Map<string, StoredFile>();
      for (const key of parsed.output.files) {
        const file: unknown = await requestValue(transaction.objectStore(FILES_STORE).get(key));
        const checked = v.safeParse(key.startsWith('picture:') ? pictureFileSchema : figureFileSchema, file);
        if (!checked.success) {
          return 'none';
        }
        files.set(key, checked.output);
      }
      const carried = computeCarriedResults(parsed.output, files);
      carriedInPage.set(notebookId, carried);
      return carried;
    } finally {
      database.close();
    }
  } catch (error) {
    console.error("A copy's results couldn't be read, so it runs as any notebook does.", error);
    return 'none';
  }
}

/**
 * The run a copy's editor starts from, or none when any cell differs from the copy as it was made: a
 * result only ever shows beside the code it came from.
 */
export function computeCarriedRun(
  carried: CarriedResults | undefined,
  cells: readonly Cell[],
  text: Pick<ArticleText, 'templates'>
): CarriedRun {
  if (carried === undefined || !checkAreSameSources(carried.sources, readResultSources(cells))) {
    return NOT_CARRIED;
  }
  const textSources = new Map(
    [...text.templates].map(([name, template]) => [name, {expressions: template.expressions}] as const)
  );
  const run = readRecordedRun(carried.record, textSources, 'readable', carried.pictureURL);
  if (run === undefined) {
    return NOT_CARRIED;
  }
  return {run, loadFigure: createRecordedFigureLoader(carried.readFigure), sources: carried.sources};
}

/** The figure files and saved pictures a recorded cell names. */
function listCellFiles(snapshot: RecordedCellSnapshot): {
  readonly figures: readonly string[];
  readonly pictures: readonly string[];
} {
  const figures: string[] = [];
  const pictures: string[] = [];
  if (snapshot.viewImage !== undefined) {
    pictures.push(snapshot.viewImage.hash);
  }
  const display = snapshot.status === 'finished' ? snapshot.display : undefined;
  if (display?.kind === 'figure' && 'hash' in display) {
    figures.push(display.hash);
    if (display.image !== undefined) {
      pictures.push(display.image.hash);
    }
  }
  return {figures, pictures};
}

/** @sideEffect Reads the host's file. */
async function readFigureFile(
  read: ReadRecordedFigure | undefined,
  hash: string
): Promise<string | undefined> {
  return read?.(hash).catch(() => undefined);
}

/** @sideEffect Fetches the picture. */
async function fetchPicture(url: string | undefined): Promise<StoredPicture | undefined> {
  if (url === undefined) {
    return undefined;
  }
  const answer = await fetch(url).catch(() => undefined);
  if (answer?.ok !== true) {
    return undefined;
  }
  const picture = await answer.blob();
  if (!picture.type.startsWith('image/')) {
    return undefined;
  }
  return {type: picture.type, bytes: await picture.arrayBuffer()};
}

/** @sideEffect Makes an object URL for each picture, kept for the page's life. */
function computeCarriedResults(stored: StoredCopy, files: ReadonlyMap<string, StoredFile>): CarriedResults {
  const pictureURLs = new Map<string, string>();
  for (const [key, file] of files) {
    if (typeof file !== 'string') {
      pictureURLs.set(key, URL.createObjectURL(new Blob([file.bytes], {type: file.type})));
    }
  }
  return {
    record: {cells: new Map(stored.cells)},
    sources: new Map(stored.sources),
    pictureURL: hash => pictureURLs.get(computePictureKey(hash)),
    readFigure: hash => {
      const file = files.get(computeFigureKey(hash));
      return Promise.resolve(typeof file === 'string' ? file : undefined);
    }
  };
}

/**
 * Writes the copy and its files, then drops the oldest copies past the limit with every file no kept
 * copy names.
 * @sideEffect Writes IndexedDB and `localStorage`.
 */
async function writeCarriedCopy(
  notebookId: string,
  stored: StoredCopy,
  files: ReadonlyMap<string, StoredFile>
): Promise<void> {
  const index = [...readIndex().filter(key => key !== notebookId), notebookId];
  const dropped = index.slice(0, -MAX_COPIES);
  const kept = index.slice(-MAX_COPIES);
  const database = await openDatabase();
  try {
    const transaction = database.transaction([COPIES_STORE, FILES_STORE], 'readwrite');
    const copies = transaction.objectStore(COPIES_STORE);
    const fileStore = transaction.objectStore(FILES_STORE);
    copies.put(stored, notebookId);
    for (const [key, file] of files) {
      fileStore.put(file, key);
    }
    for (const key of dropped) {
      copies.delete(key);
    }
    if (dropped.length > 0) {
      await deleteUnnamedFiles(copies, fileStore, kept);
    }
    await new Promise<void>((resolve, reject) => {
      transaction.addEventListener('complete', () => resolve());
      transaction.addEventListener('error', () => reject(transaction.error));
      transaction.addEventListener('abort', () => reject(transaction.error));
    });
  } finally {
    database.close();
  }
  writeLocal(INDEX_KEY, JSON.stringify(kept));
}

/** @sideEffect Deletes each file none of the `kept` copies names. */
async function deleteUnnamedFiles(
  copies: IDBObjectStore,
  fileStore: IDBObjectStore,
  kept: readonly string[]
): Promise<void> {
  const named = new Set<string>();
  for (const key of kept) {
    const parsed = v.safeParse(storedCopySchema, await requestValue(copies.get(key)));
    for (const file of parsed.success ? parsed.output.files : []) {
      named.add(file);
    }
  }
  const keys = (await requestValue(fileStore.getAllKeys())) as readonly IDBValidKey[];
  for (const key of keys) {
    if (typeof key === 'string' && !named.has(key)) {
      fileStore.delete(key);
    }
  }
}

/** @sideEffect Reads `localStorage`. */
function readIndex(): readonly string[] {
  const stored = readLocal(INDEX_KEY);
  if (stored === undefined) {
    return [];
  }
  try {
    const parsed = v.safeParse(indexSchema, JSON.parse(stored));
    return parsed.success ? parsed.output : [];
  } catch {
    return [];
  }
}

/** @sideEffect Opens IndexedDB, creating its stores the first time. */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    opening.addEventListener('upgradeneeded', () => {
      opening.result.createObjectStore(COPIES_STORE);
      opening.result.createObjectStore(FILES_STORE);
    });
    opening.addEventListener('success', () => resolve(opening.result));
    opening.addEventListener('error', () => reject(opening.error));
    opening.addEventListener('blocked', () => reject(new Error('The carried results database is blocked.')));
  });
}

function requestValue(request: IDBRequest): Promise<unknown> {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error));
  });
}

function computeFigureKey(hash: string): string {
  return `figure:${hash}`;
}

function computePictureKey(hash: string): string {
  return `picture:${hash}`;
}
