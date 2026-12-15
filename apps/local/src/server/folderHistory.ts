/*
 * A folder notebook's versions, kept apart from the folder in this person's cache, so a folder under git
 * gains no files. Each notebook has its own folder there, named by hashes of the notebook folder's path
 * and the file's path inside it. It also keeps the text the app last knew the file held, so a change
 * made outside the app is kept as a version too.
 */

import {createHash} from 'node:crypto';
import {mkdir, readFile, rename, rm, unlink} from 'node:fs/promises';
import {dirname, join} from 'node:path';

import type {NotebookVersion, NotebookVersionCapture} from '@typerionlabs/editor/versions';
import {
  BROWSER_NOTEBOOK_VERSIONS,
  checkHasCaptureIntervalPassed,
  checkShouldCaptureVersion,
  notebookVersionSchema,
  thinNotebookVersions
} from '@typerionlabs/editor/versions';
import * as v from 'valibot';

import {writeFileAtomic} from '#/server/atomicWrite.ts';

/*
 * Types.
 */

/** The text the app last saw the file hold, its version, and whether this app's own editing wrote it. */
export type KnownText = {
  readonly version: string;
  readonly text: string;
  readonly isOwnWork: boolean;
};

export type FileHistory = {
  /** Oldest first. */
  readonly list: () => Promise<readonly NotebookVersion[]>;
  /** A version's text, or `undefined` for one this history doesn't hold. */
  readonly readText: (versionId: string) => Promise<string | undefined>;
  /** Keeps `text` as a version when the capture rules call for one. */
  readonly capture: (
    source: {readonly text: string; readonly isOwnWork: boolean},
    capture: NotebookVersionCapture,
    revertedFrom?: string
  ) => Promise<void>;
  readonly readKnown: () => Promise<KnownText | undefined>;
  readonly writeKnown: (known: KnownText) => Promise<void>;
  /** Changes whenever a version is kept or thinned, so a removal can be fenced on the history it saw. */
  readonly readToken: () => Promise<string>;
  readonly remove: () => Promise<void>;
  /** Makes this history the one of the notebook at `path`, replacing any that path had left behind. */
  readonly moveTo: (path: string) => Promise<void>;
};

/*
 * Constants.
 */

/** A local disk holds as much history as a browser does. */
const VERSION_LIMIT = BROWSER_NOTEBOOK_VERSIONS;

const FOLDER_KEY_LENGTH = 24;

const FILE_KEY_LENGTH = 32;

const VERSIONS_FILE = 'versions.json';

const KNOWN_FILE = 'known.json';

const KNOWN_TEXT_FILE = 'known.txt';

const SOURCES_DIR = 'sources';

/*
 * Schemas.
 */

const versionsSchema = v.array(notebookVersionSchema);

const knownSchema = v.strictObject({version: v.string(), isOwnWork: v.boolean()});

/*
 * Helpers.
 */

/** The history of the notebook at `path` inside the folder at `folder`, kept under `historyRoot`. */
export function openFileHistory(historyRoot: string, folder: string, path: string): FileHistory {
  const dir = computeHistoryDir(historyRoot, folder, path);
  const sourcePath = (versionId: string) => join(dir, SOURCES_DIR, `${versionId}.txt`);
  const list = async (): Promise<readonly NotebookVersion[]> => {
    const text = await readOptional(join(dir, VERSIONS_FILE));
    return text === undefined ? [] : v.parse(versionsSchema, JSON.parse(text));
  };
  const readText = async (versionId: string): Promise<string | undefined> => {
    if (!/^[1-9]\d*$/.test(versionId)) {
      return undefined;
    }
    return readOptional(sourcePath(versionId));
  };
  return {
    list,
    readText,
    capture: async (source, capture, revertedFrom) => {
      const versions = await list();
      const last = versions.at(-1);
      const now = Date.now();
      if (capture.reason === 'automatic' && !checkHasCaptureIntervalPassed(last?.capturedAt, now)) {
        return;
      }
      const previous = last === undefined ? undefined : await readPredecessor(last, readText);
      if (!checkShouldCaptureVersion({last: previous, now, reason: capture.reason, text: source.text})) {
        return;
      }
      const sequence = String(Number(last?.id ?? 0) + 1);
      const version: NotebookVersion = {
        id: sequence,
        capturedAt: now,
        reason: capture.reason,
        isOwnWork: source.isOwnWork,
        origin: capture.origin,
        revertedFrom
      };
      await mkdir(join(dir, SOURCES_DIR), {recursive: true});
      // The source lands first, so a version listed always has its text.
      await writeFileAtomic(sourcePath(sequence), source.text);
      const all = [...versions, version];
      const kept = thinNotebookVersions(all, {limit: VERSION_LIMIT});
      await writeFileAtomic(join(dir, VERSIONS_FILE), JSON.stringify(kept));
      const keptIds = new Set(kept.map(entry => entry.id));
      for (const removed of all.filter(entry => !keptIds.has(entry.id))) {
        await unlink(sourcePath(removed.id)).catch(() => undefined);
      }
    },
    readKnown: async () => {
      const [record, text] = await Promise.all([
        readOptional(join(dir, KNOWN_FILE)),
        readOptional(join(dir, KNOWN_TEXT_FILE))
      ]);
      if (record === undefined || text === undefined) {
        return undefined;
      }
      const parsed = v.safeParse(knownSchema, JSON.parse(record));
      return parsed.success ? {...parsed.output, text} : undefined;
    },
    writeKnown: async known => {
      await mkdir(dir, {recursive: true});
      // The text lands before the record naming its version, so a record never names another text.
      await writeFileAtomic(join(dir, KNOWN_TEXT_FILE), known.text);
      await writeFileAtomic(
        join(dir, KNOWN_FILE),
        JSON.stringify({version: known.version, isOwnWork: known.isOwnWork})
      );
    },
    readToken: async () => JSON.stringify(await list()),
    remove: () => rm(dir, {recursive: true, force: true}),
    moveTo: async to => {
      const target = computeHistoryDir(historyRoot, folder, to);
      await rm(target, {recursive: true, force: true});
      await mkdir(dirname(target), {recursive: true});
      await rename(dir, target).catch((error: unknown) => {
        // A notebook with no history yet has nothing to move.
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
          throw error;
        }
      });
    }
  };
}

function computeHistoryDir(historyRoot: string, folder: string, path: string): string {
  return join(
    historyRoot,
    hashKey(folder).slice(0, FOLDER_KEY_LENGTH),
    hashKey(path).slice(0, FILE_KEY_LENGTH)
  );
}

async function readPredecessor(
  last: NotebookVersion,
  readText: (versionId: string) => Promise<string | undefined>
): Promise<{readonly capturedAt: number; readonly text: string}> {
  const text = await readText(last.id);
  if (text === undefined) {
    throw new Error('The preceding notebook version has no source.');
  }
  return {capturedAt: last.capturedAt, text};
}

/** @sideEffect Reads the file. */
async function readOptional(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

function hashKey(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
