/*
 * A folder on this machine as a notebook store: every `*.typerion.md` file under it, in any subfolder but
 * `node_modules` and dot-folders, is a notebook whose id is its path. The server keeps an index of the
 * files' titles and times, built once and then kept by watching the folder, so a listing reads no file
 * and a change on disk reaches the page without anything polling. Every path is checked to stay inside
 * the folder, and symbolic links are never followed, so no request reaches a file outside it.
 */

import {createHash} from 'node:crypto';
import {watch} from 'node:fs';
import type {FSWatcher} from 'node:fs';
import {link, lstat, open, readdir, readFile, realpath, stat, unlink, writeFile} from 'node:fs/promises';
import {basename, dirname, join, sep} from 'node:path';

import type {NotebookVersionCapture} from '@typerionlabs/editor/versions';
import type * as v from 'valibot';

import {checkIsNotebookPath, NOTEBOOK_FILE_SUFFIX} from '#/schemas/notebookFolder.ts';
import type {
  captureAnswerSchema,
  NotebookFolderSummary,
  removeAnswerSchema,
  saveAnswerSchema,
  versionListAnswerSchema,
  versionTextAnswerSchema
} from '#/schemas/notebookFolder.ts';
import {writeFileAtomic} from '#/server/atomicWrite.ts';
import {openFileHistory} from '#/server/folderHistory.ts';
import type {FileHistory, KnownText} from '#/server/folderHistory.ts';
import {moveToTrash} from '#/server/trash.ts';
import type {TrashPlace} from '#/server/trash.ts';

/*
 * Types.
 */

export type SaveAnswer = v.InferOutput<typeof saveAnswerSchema>;

export type RemoveAnswer = v.InferOutput<typeof removeAnswerSchema>;

export type CaptureAnswer = v.InferOutput<typeof captureAnswerSchema>;

export type SaveCapture = NotebookVersionCapture & {
  readonly reason: 'automatic' | 'conflict' | 'other-writer';
};

export type NotebookFolder = {
  /** The folder's own name, which the page shows above its notebooks. */
  readonly name: string;
  /** The folder's absolute path. */
  readonly path: string;
  /** Newest edit first. */
  readonly list: () => Promise<readonly NotebookFolderSummary[]>;
  /** The file's text and version, or `undefined` when there's no such file. */
  readonly read: (id: string) => Promise<{readonly text: string; readonly version: string} | undefined>;
  readonly save: (id: string, text: string, over: string, capture?: SaveCapture) => Promise<SaveAnswer>;
  /** @throws `FolderRefusal` when `id` is taken or isn't a path inside the folder. */
  readonly create: (text: string, id?: string) => Promise<{readonly id: string; readonly version: string}>;
  readonly remove: (
    id: string,
    fence: {readonly over?: string; readonly historyOver?: string}
  ) => Promise<RemoveAnswer>;
  readonly versions: {
    readonly list: (id: string) => Promise<v.InferOutput<typeof versionListAnswerSchema>>;
    readonly read: (id: string, versionId: string) => Promise<v.InferOutput<typeof versionTextAnswerSchema>>;
    readonly capture: (
      id: string,
      text: string,
      over: string,
      capture: NotebookVersionCapture
    ) => Promise<CaptureAnswer>;
    readonly revert: (id: string, versionId: string, over: string) => Promise<SaveAnswer>;
  };
  /** Hears the ids of notebooks that changed, appeared or went. Returns how to stop. */
  readonly subscribe: (listener: (ids: readonly string[]) => void) => () => void;
  /** @sideEffect Stops watching the folder. */
  readonly close: () => void;
};

/** Where the folder, its history and the system's trash are. */
export type NotebookFolderPlaces = {
  readonly root: string;
  readonly historyRoot: string;
  readonly trash: TrashPlace;
};

type IndexEntry = NotebookFolderSummary & {readonly size: number};

type FileText = {readonly text: string; readonly version: string};

/*
 * Constants.
 */

/** How long the folder must be quiet before its changes are read, so a burst, as a `git checkout`, is one. */
const WATCH_QUIET_MS = 60;

/** Enough for any front matter's title, which sits in its first lines. */
const HEAD_BYTES = 4096;

const SKIPPED_FOLDERS: readonly string[] = ['node_modules'];

const FRONT_MATTER_FENCE = '---';

/** A file name made from a title keeps to letters and digits, and stays short. */
const MAX_NAME_LENGTH = 60;

const UNTITLED_NAME = 'untitled';

const MAX_NAME_ATTEMPTS = 1000;

const NOTEBOOK_GONE = 'The saved notebook is no longer available.';

const VERSION_GONE = 'The notebook version is no longer available.';

/*
 * Helpers.
 */

/** A request the folder refuses, said to the person as it is. */
export class FolderRefusal extends Error {}

/**
 * Opens the folder at `places.root` as a store, and starts watching it.
 * @sideEffect Watches the folder.
 * @throws When the folder isn't there or isn't a folder.
 */
export async function openNotebookFolder(places: NotebookFolderPlaces): Promise<NotebookFolder> {
  const root = await realpath(places.root);
  if (!(await stat(root)).isDirectory()) {
    throw new Error(`${places.root} isn't a folder.`);
  }
  const index = new Map<string, IndexEntry>();
  const listeners = new Set<(ids: readonly string[]) => void>();
  const queue: {tail: Promise<unknown>} = {tail: Promise.resolve()};
  /** Where a notebook the app renamed went, so a page that still names its old path reaches it. */
  const moved = new Map<string, string>();

  const emit = (ids: readonly string[]): void => {
    if (ids.length === 0) {
      return;
    }
    for (const listener of listeners) {
      listener(ids);
    }
  };
  const history = (id: string): FileHistory => openFileHistory(places.historyRoot, root, id);
  /**
   * One operation at a time, so a save, a capture, a rename and a watched change never interleave, even
   * when two pages name one notebook by its old and new paths.
   */
  const serialize = <Result>(work: () => Promise<Result>): Promise<Result> => {
    const next = queue.tail.then(work, work);
    queue.tail = next.catch(() => undefined);
    return next;
  };
  /** Re-reads one notebook's row, and says whether it changed. */
  const refreshEntry = async (id: string): Promise<boolean> => {
    const before = index.get(id);
    const after = await readEntry(root, id, before);
    if (after === undefined) {
      index.delete(id);
    } else {
      index.set(id, after);
    }
    return !checkIsSameEntry(before, after);
  };

  const pending = {names: new Set<string>(), timer: undefined as NodeJS.Timeout | undefined};
  const flush = async (): Promise<void> => {
    const names = [...pending.names];
    pending.names.clear();
    const changed = new Set<string>();
    for (const name of names) {
      for (const id of await applyWatched(root, name, index, refreshEntry)) {
        changed.add(id);
      }
    }
    for (const id of changed) {
      if (index.has(id)) {
        await serialize(() => noticeOnDisk(root, id, history(id))).catch((error: unknown) => {
          console.warn(`Typerion couldn't keep the version ${id} had before it changed on disk:`, error);
        });
      }
    }
    emit([...changed]);
  };
  const watcher: FSWatcher = watch(root, {recursive: true}, (_event, filename) => {
    pending.names.add(filename === null ? '' : String(filename).split(sep).join('/'));
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => {
      void flush().catch((error: unknown) => console.error("Typerion couldn't read a folder change:", error));
    }, WATCH_QUIET_MS);
  });
  watcher.on('error', error => console.error(`Typerion stopped hearing changes in ${root}:`, error));
  // Built once the watcher listens, so a change made while it's built is still heard.
  await scanInto(root, '', index);

  /** The notebook at `id`, or where the app moved it when its file is gone. */
  const readExisting = async (
    id: string
  ): Promise<{readonly id: string; readonly path: string; readonly file: FileText} | undefined> => {
    const path = await resolveNotebookPath(root, id);
    const file = await readFileText(path);
    if (file !== undefined) {
      return {id, path, file};
    }
    const next = moved.get(id);
    return next === undefined ? undefined : readExisting(next);
  };
  /**
   * Renames the file after a write whose title changed, when the app picked its name, and updates the
   * index. Returns where the notebook is now. A rename that fails leaves the file where it was.
   * @sideEffect Renames the file and moves its history.
   */
  const settleWrite = async (id: string, before: string, after: string): Promise<string> => {
    const names = listRetitledNames(id, readFrontMatterTitle(before), readFrontMatterTitle(after));
    const to = await moveNotebookFile(root, id, names, history).catch((error: unknown) => {
      console.warn(`Typerion couldn't rename ${id} after its title:`, error);
      return undefined;
    });
    await refreshEntry(id);
    if (to === undefined) {
      emit([id]);
      return id;
    }
    moved.set(id, to);
    // The new path is a file again, so it never leads on to an older notebook.
    moved.delete(to);
    await refreshEntry(to);
    emit([id, to]);
    return to;
  };

  return {
    name: basename(root),
    path: root,
    list: async () => {
      const rows = [...index.values()]
        .map(({id, title, editedAt}) => ({id, title, editedAt}))
        .toSorted((first, second) => second.editedAt - first.editedAt);
      return markRepeatedTitles(rows);
    },
    read: id =>
      serialize(async () => {
        const found = await readExisting(id);
        if (found === undefined) {
          return undefined;
        }
        const known = await noticeOnDisk(root, found.id, history(found.id), found.file);
        if (known === undefined) {
          await history(found.id).writeKnown({...found.file, isOwnWork: false});
        }
        return found.file;
      }),
    save: (id, text, over, capture = {reason: 'automatic'}) =>
      serialize(async () => {
        const found = await readExisting(id);
        if (found === undefined) {
          return {kind: 'refused', message: NOTEBOOK_GONE};
        }
        const {file, path, id: at} = found;
        const notebookHistory = history(at);
        const known = await noticeOnDisk(root, at, notebookHistory, file);
        // The very text on disk is no conflict, so two editors saving the same text converge.
        if (file.text === text) {
          return {kind: 'saved', version: file.version, id: computeMovedId(id, at)};
        }
        if (file.version !== over) {
          return {kind: 'conflict', current: file.version};
        }
        const captureError = await captureQuietly(() =>
          notebookHistory.capture(
            {text: file.text, isOwnWork: known?.isOwnWork ?? false},
            computePredecessorCapture(capture, known)
          )
        );
        const version = await writeNotebook(path, text);
        await notebookHistory.writeKnown({version, text, isOwnWork: capture.reason !== 'other-writer'});
        const now = await settleWrite(at, file.text, text);
        return {kind: 'saved', version, id: computeMovedId(id, now), versionCaptureError: captureError};
      }),
    create: async (text, id) => {
      const created = await createNotebookFile(root, text, id);
      await history(created.id).writeKnown({version: created.version, text, isOwnWork: true});
      await refreshEntry(created.id);
      emit([created.id]);
      return created;
    },
    remove: (id, fence) =>
      serialize(async () => {
        const found = await readExisting(id);
        if (found === undefined) {
          return {kind: 'removed'};
        }
        const notebookHistory = history(found.id);
        if (fence.over !== undefined && fence.over !== found.file.version) {
          return {kind: 'changed', version: found.file.version};
        }
        if (fence.historyOver !== undefined && fence.historyOver !== (await notebookHistory.readToken())) {
          return {kind: 'changed', version: found.file.version};
        }
        await moveToTrash(found.path, places.trash);
        await notebookHistory.remove();
        index.delete(found.id);
        emit([found.id]);
        return {kind: 'removed'};
      }),
    versions: {
      list: async id => {
        const at = (await readExisting(id))?.id ?? id;
        return {kind: 'ok', value: [...(await history(at).list())]};
      },
      read: async (id, versionId) => {
        const at = (await readExisting(id))?.id ?? id;
        return {kind: 'ok', value: await history(at).readText(versionId)};
      },
      capture: (id, text, over, capture) =>
        serialize(async () => {
          const found = await readExisting(id);
          if (found === undefined) {
            return {kind: 'refused', message: NOTEBOOK_GONE};
          }
          const notebookHistory = history(found.id);
          await noticeOnDisk(root, found.id, notebookHistory, found.file);
          if (found.file.version !== over) {
            return {kind: 'conflict', current: found.file.version};
          }
          await notebookHistory.capture({text, isOwnWork: capture.reason !== 'revert'}, capture);
          return {kind: 'captured'};
        }),
      revert: (id, versionId, over) =>
        serialize(async () => {
          const found = await readExisting(id);
          if (found === undefined) {
            return {kind: 'refused', message: NOTEBOOK_GONE};
          }
          const notebookHistory = history(found.id);
          const known = await noticeOnDisk(root, found.id, notebookHistory, found.file);
          if (found.file.version !== over) {
            return {kind: 'conflict', current: found.file.version};
          }
          const source = await notebookHistory.readText(versionId);
          if (source === undefined) {
            return {kind: 'refused', message: VERSION_GONE};
          }
          await notebookHistory.capture(
            {text: found.file.text, isOwnWork: known?.isOwnWork ?? false},
            {reason: 'before-revert'}
          );
          await notebookHistory.capture({text: source, isOwnWork: false}, {reason: 'revert'}, versionId);
          const version = await writeNotebook(found.path, source);
          await notebookHistory.writeKnown({version, text: source, isOwnWork: false});
          const now = await settleWrite(found.id, found.file.text, source);
          return {kind: 'saved', version, id: computeMovedId(id, now)};
        })
    },
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: () => {
      clearTimeout(pending.timer);
      watcher.close();
    }
  };
}

/** The title a notebook file's front matter gives in its first lines, or `undefined` for none. */
export function readFrontMatterTitle(head: string): string | undefined {
  const lines = head.replace(/^﻿/, '').split(/\r?\n/);
  if (lines[0]?.trimEnd() !== FRONT_MATTER_FENCE) {
    return undefined;
  }
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === FRONT_MATTER_FENCE);
  const front = end < 0 ? lines.slice(1) : lines.slice(1, end);
  const line = front.find(entry => entry.startsWith('title:'));
  if (line === undefined) {
    return undefined;
  }
  const title = readYamlScalar(line.slice('title:'.length).trim());
  return title === undefined || title.trim() === '' ? undefined : title;
}

/**
 * The paths a notebook's file at `id` takes when its title changes from `before` to `after`, first free
 * first, beside it in its folder. None when the title is the same, when the person named the file, or when
 * its name already suits the new title. A name the app picks is `untitled`, or the previous title's, each
 * with or without a number.
 */
export function listRetitledNames(
  id: string,
  before: string | undefined,
  after: string | undefined
): readonly string[] {
  if (before === after) {
    return [];
  }
  const stem = basename(id).slice(0, -NOTEBOOK_FILE_SUFFIX.length);
  const isPicked =
    checkIsPickedStem(stem, computeTitleStem(before)) || checkIsPickedStem(stem, UNTITLED_NAME);
  if (!isPicked || checkIsPickedStem(stem, computeTitleStem(after))) {
    return [];
  }
  const folder = id.slice(0, id.length - basename(id).length);
  return listNewNames(after).map(name => `${folder}${name}`);
}

/** Rows that share a title carry their file's path, so the person can tell them apart. */
export function markRepeatedTitles(rows: readonly NotebookFolderSummary[]): readonly NotebookFolderSummary[] {
  const titles = rows.map(row => row.title.trim());
  return rows.map((row, index) => {
    const isRepeated = titles.indexOf(titles[index]!) !== titles.lastIndexOf(titles[index]!);
    return isRepeated ? {...row, detail: row.id} : row;
  });
}

/**
 * Applies one watched name to the index: a notebook file is read again, and a folder, or a name that went,
 * is scanned again beneath it. Returns the ids whose rows changed.
 * @sideEffect Updates `index`.
 */
async function applyWatched(
  root: string,
  name: string,
  index: Map<string, IndexEntry>,
  refreshEntry: (id: string) => Promise<boolean>
): Promise<readonly string[]> {
  if (checkIsSkipped(name)) {
    return [];
  }
  if (checkIsNotebookPath(name)) {
    return (await refreshEntry(name)) ? [name] : [];
  }
  const kind = name === '' ? 'folder' : await readKind(join(root, ...name.split('/')));
  return kind === 'file' ? [] : rescanUnder(root, name, kind, index);
}

/**
 * Scans the folder `name` again, or forgets its rows when it went. Returns the ids whose rows changed.
 * @sideEffect Updates `index`.
 */
async function rescanUnder(
  root: string,
  name: string,
  kind: 'folder' | 'gone',
  index: Map<string, IndexEntry>
): Promise<readonly string[]> {
  const prefix = name === '' ? '' : `${name}/`;
  const before = new Map([...index].filter(([id]) => id.startsWith(prefix)));
  for (const id of before.keys()) {
    index.delete(id);
  }
  if (kind === 'folder') {
    await scanInto(root, name, index, before);
  }
  const gone = [...before.keys()].filter(id => !index.has(id));
  const changed = [...index.keys()].filter(
    id => id.startsWith(prefix) && !checkIsSameEntry(before.get(id), index.get(id))
  );
  return [...gone, ...changed];
}

/**
 * Walks the folder `under` the root, adding a row for each notebook file. A row whose file kept its size
 * and time is taken from `previous`, so a rescan reads only files that changed.
 * @sideEffect Updates `index`, reading each new or changed file's first bytes.
 */
async function scanInto(
  root: string,
  under: string,
  index: Map<string, IndexEntry>,
  previous: ReadonlyMap<string, IndexEntry> = new Map()
): Promise<void> {
  const entries = await readdir(join(root, ...(under === '' ? [] : under.split('/'))), {
    withFileTypes: true
  }).catch(() => []);
  for (const entry of entries) {
    const id = under === '' ? entry.name : `${under}/${entry.name}`;
    if (entry.isSymbolicLink() || checkIsSkipped(id)) {
      continue;
    }
    if (entry.isDirectory()) {
      await scanInto(root, id, index, previous);
    } else if (entry.isFile() && checkIsNotebookPath(id)) {
      await addEntry(root, id, index, previous.get(id));
    }
  }
}

/** @sideEffect Adds the file's row to `index`, reading its first bytes unless `previous` describes it. */
async function addEntry(
  root: string,
  id: string,
  index: Map<string, IndexEntry>,
  previous: IndexEntry | undefined
): Promise<void> {
  const row = await readEntry(root, id, previous);
  if (row !== undefined) {
    index.set(id, row);
  }
}

/** A dot-folder, a dot-file or anything under `node_modules`, which the listing leaves out. */
function checkIsSkipped(name: string): boolean {
  return name.split('/').some(part => part.startsWith('.') || SKIPPED_FOLDERS.includes(part));
}

/** @sideEffect Reads the file's first bytes, unless `previous` still describes it. */
async function readEntry(
  root: string,
  id: string,
  previous: IndexEntry | undefined
): Promise<IndexEntry | undefined> {
  const path = join(root, ...id.split('/'));
  const found = await lstat(path).catch(() => undefined);
  if (found === undefined || !found.isFile()) {
    return undefined;
  }
  if (previous !== undefined && previous.editedAt === found.mtimeMs && previous.size === found.size) {
    return previous;
  }
  const head = await readHead(path);
  const title = readFrontMatterTitle(head) ?? basename(id).slice(0, -NOTEBOOK_FILE_SUFFIX.length);
  return {id, title, editedAt: found.mtimeMs, size: found.size};
}

/** @sideEffect Reads up to `HEAD_BYTES` of the file. */
async function readHead(path: string): Promise<string> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const {bytesRead} = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

function checkIsSameEntry(first: IndexEntry | undefined, second: IndexEntry | undefined): boolean {
  return (
    first?.title === second?.title && first?.editedAt === second?.editedAt && first?.size === second?.size
  );
}

async function readKind(path: string): Promise<'file' | 'folder' | 'gone'> {
  const found = await lstat(path).catch(() => undefined);
  if (found === undefined) {
    return 'gone';
  }
  return found.isDirectory() ? 'folder' : 'file';
}

/**
 * When the file holds something other than the text the app last knew, that text is kept as a version
 * replaced by another writer, and the file's text becomes the known one. Returns what the app knew
 * before, or `undefined` when it knew nothing of the file.
 * @sideEffect Writes the notebook's history.
 */
async function noticeOnDisk(
  root: string,
  id: string,
  notebookHistory: FileHistory,
  onDisk?: FileText
): Promise<KnownText | undefined> {
  const known = await notebookHistory.readKnown();
  if (known === undefined) {
    return undefined;
  }
  const file = onDisk ?? (await readFileText(join(root, ...id.split('/'))));
  if (file === undefined || file.version === known.version) {
    return known;
  }
  await notebookHistory.capture({text: known.text, isOwnWork: known.isOwnWork}, {reason: 'other-writer'});
  await notebookHistory.writeKnown({...file, isOwnWork: false});
  return {...file, isOwnWork: false};
}

/**
 * The text being saved over is kept as its own capture's reason says, except that another writer's text
 * is always kept, since the interval between automatic captures is for the person's own typing.
 */
function computePredecessorCapture(
  capture: SaveCapture,
  known: KnownText | undefined
): NotebookVersionCapture {
  if (capture.reason !== 'automatic' || known?.isOwnWork === true) {
    return capture;
  }
  return {...capture, reason: 'other-writer'};
}

/** A capture that fails never fails the save. Its message is returned for the editor to report. */
async function captureQuietly(work: () => Promise<void>): Promise<string | undefined> {
  try {
    await work();
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Where notebook `id` is on disk. The path is checked first, then its folder's real place, so no `..`, no
 * absolute path and no symbolic link, the file's or a folder's, leads outside the root.
 * @throws `FolderRefusal` when it isn't a notebook's path inside the folder.
 */
async function resolveNotebookPath(root: string, id: string): Promise<string> {
  assertNotebookPath(id);
  const path = join(root, ...id.split('/'));
  const folder = await realpath(dirname(path)).catch(() => undefined);
  if (folder === undefined) {
    return path;
  }
  if (folder !== root && !folder.startsWith(`${root}${sep}`)) {
    throw new FolderRefusal(`${id} isn't inside the folder.`);
  }
  const found = await lstat(path).catch(() => undefined);
  if (found !== undefined && !found.isFile()) {
    throw new FolderRefusal(`${id} isn't a file.`);
  }
  return join(folder, basename(path));
}

/** @throws `FolderRefusal` when `id` isn't a notebook's path. */
function assertNotebookPath(id: string): void {
  if (!checkIsNotebookPath(id)) {
    throw new FolderRefusal(`${id} isn't a ${NOTEBOOK_FILE_SUFFIX} file's path inside the folder.`);
  }
}

/** @sideEffect Reads the file. Returns `undefined` when it isn't there. */
async function readFileText(path: string): Promise<FileText | undefined> {
  try {
    const text = await readFile(path, 'utf8');
    return {text, version: computeVersion(text)};
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      return undefined;
    }
    throw error;
  }
}

/** @sideEffect Writes the file whole, keeping its permissions. */
async function writeNotebook(path: string, text: string): Promise<string> {
  await writeFileAtomic(path, text, (await stat(path)).mode);
  return computeVersion(text);
}

/**
 * Writes a new notebook file, at `id` or under a name its title gives, never over another file.
 * @sideEffect Writes the file.
 * @throws `FolderRefusal` when `id` is taken or isn't a path inside the folder.
 */
async function createNotebookFile(
  root: string,
  text: string,
  id: string | undefined
): Promise<{readonly id: string; readonly version: string}> {
  const candidates = id === undefined ? listNewNames(readFrontMatterTitle(text)) : [id];
  for (const candidate of candidates) {
    const path = await resolveNotebookPath(root, candidate);
    try {
      await writeFile(path, text, {flag: 'wx'});
      return {id: candidate, version: computeVersion(text)};
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
        throw error;
      }
    }
  }
  throw new FolderRefusal(`${candidates[0] ?? UNTITLED_NAME} already exists.`);
}

/**
 * Moves the notebook at `id` to the first of `names` that's free, with its history, never over another
 * file. Returns its new path, or `undefined` when `names` is empty or every one is taken.
 * @sideEffect Renames the file and moves its history.
 */
async function moveNotebookFile(
  root: string,
  id: string,
  names: readonly string[],
  history: (id: string) => FileHistory
): Promise<string | undefined> {
  const from = await resolveNotebookPath(root, id);
  for (const name of names) {
    const to = await resolveNotebookPath(root, name);
    // A link fails when its name is taken, where a rename would replace the file there.
    const isLinked = await link(from, to).then(
      () => true,
      (error: unknown) => {
        if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
          return false;
        }
        throw error;
      }
    );
    if (isLinked) {
      await finishMove({id, name, from, to}, history);
      return name;
    }
  }
  return undefined;
}

/**
 * Moves the history to the new path, then drops the old name, undoing both when either fails.
 * @sideEffect Moves the history and unlinks a name.
 */
async function finishMove(
  move: {readonly id: string; readonly name: string; readonly from: string; readonly to: string},
  history: (id: string) => FileHistory
): Promise<void> {
  try {
    await history(move.id).moveTo(move.name);
  } catch (error) {
    await unlink(move.to);
    throw error;
  }
  try {
    await unlink(move.from);
  } catch (error) {
    await history(move.name).moveTo(move.id);
    await unlink(move.to);
    throw error;
  }
}

/** The id a page asked for, when the notebook is elsewhere now, or `undefined` when it's still there. */
function computeMovedId(asked: string, at: string): string | undefined {
  return asked === at ? undefined : at;
}

/** `stem`, or `stem` with a number of 2 or more, as `listNewNames` gives them. */
function checkIsPickedStem(stem: string, base: string): boolean {
  if (stem === base) {
    return true;
  }
  const number = stem.startsWith(`${base}-`) ? stem.slice(base.length + 1) : '';
  return /^[1-9]\d*$/.test(number) && Number(number) >= 2;
}

/** `stars.typerion.md`, then `stars-2.typerion.md` and on, from a title of "Stars". */
function listNewNames(title: string | undefined): readonly string[] {
  const stem = computeTitleStem(title);
  return Array.from(
    {length: MAX_NAME_ATTEMPTS},
    (_, index) => `${index === 0 ? stem : `${stem}-${index + 1}`}${NOTEBOOK_FILE_SUFFIX}`
  );
}

function computeTitleStem(title: string | undefined): string {
  return computeFileStem(title ?? '') || UNTITLED_NAME;
}

function computeFileStem(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_NAME_LENGTH)
    .replace(/^-+|-+$/g, '');
}

/** A YAML scalar as a front matter's `title:` writes one: double-quoted, single-quoted or plain. */
function readYamlScalar(value: string): string | undefined {
  if (value.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(value);
      return typeof parsed === 'string' ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  if (value.startsWith("'")) {
    return value.endsWith("'") && value.length > 1 ? value.slice(1, -1).replaceAll("''", "'") : undefined;
  }
  return value.replace(/\s+#.*$/, '');
}

function computeVersion(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
