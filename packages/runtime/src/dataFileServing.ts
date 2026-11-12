/*
 * The host's side of a cell reading its notebook's files. Notebook code shares the sandbox's origin, so
 * it can ask for anything. The host answers only for a path the run's own lock lists, by the SHA-256
 * that lock pins, and sends a file only once its bytes match it.
 */

import {computeSha256} from '@typerionlabs/python/hash';

import type {FileAnswer} from '#/createRuntimeHost.ts';
import {PUBLISHED_PAGE_READS_NO_FILES} from '#/dataFileSentences.ts';
import {MAX_DATA_FILE_BYTES} from '#/schemas/limits.ts';
import {MAX_ERROR_LENGTH, RUNTIME_CHANNEL} from '#/schemas/messages.ts';
import type {HostMessage, ReadDataFileMessage} from '#/schemas/messages.ts';

/*
 * Types.
 */

type DataFileMessage = Extract<HostMessage, {readonly type: 'data-file'}>;

type DataFileAnswer = DataFileMessage['answer'];

/*
 * Constants.
 */

const UNLISTED: DataFileAnswer = {outcome: 'unlisted'};

/**
 * @param readFile The store's read of one of the notebook's files by its SHA-256, or `undefined` for a
 * page no store stands behind.
 * @param post Sends a message to the sandbox, transferring the buffers listed.
 * @sideEffect Holds each tracked run's lock.
 */
export function createDataFileServing(
  readFile: ((sha256: string) => Promise<FileAnswer>) | undefined,
  post: (
    message: Extract<HostMessage, {readonly type: 'data-file'}>,
    transfer: readonly ArrayBuffer[]
  ) => void
) {
  const filesByRun = new Map<number, Readonly<Record<string, string>>>();
  // One read and one check per file however many cells, or hostile code, ask for it at once.
  const checksBySha256 = new Map<string, Promise<DataFileAnswer | undefined>>();
  const state = {isDisposed: false};
  /** @sideEffect Reads the store once for every request waiting on `sha256`. */
  const checkFile = (sha256: string, path: string): Promise<DataFileAnswer | undefined> => {
    const pending = checksBySha256.get(sha256);
    if (pending !== undefined) {
      return pending;
    }
    const check = computeAnswer(readFile, sha256, path).finally(() => checksBySha256.delete(sha256));
    checksBySha256.set(sha256, check);
    return check;
  };
  return {
    /** @sideEffect Keeps the lock run `runId` was sent with. */
    track: (runId: number, files: Readonly<Record<string, string>>): void => {
      filesByRun.set(runId, files);
    },
    /** @sideEffect Forgets the locks of runs before `runId`. */
    forgetBefore: (runId: number): void => {
      for (const tracked of filesByRun.keys()) {
        if (tracked < runId) {
          filesByRun.delete(tracked);
        }
      }
    },
    /**
     * Answers one request. A store that fails rather than answers is logged, and the sandbox's own
     * deadline tells the cell its file didn't arrive.
     * @sideEffect Reads the store, and posts the answer.
     */
    serve: async (request: ReadDataFileMessage): Promise<void> => {
      const sha256 = readPin(filesByRun.get(request.runId), request.path);
      const checked = sha256 === undefined ? UNLISTED : await checkFile(sha256, request.path);
      if (checked === undefined || state.isDisposed) {
        return;
      }
      // Each answer transfers its own copy, so the checked bytes stay whole for the others waiting.
      const answer = checked.outcome === 'file' ? {...checked, bytes: checked.bytes.slice(0)} : checked;
      const transfer = answer.outcome === 'file' ? [answer.bytes] : [];
      const {requestId, path} = request;
      post({channel: RUNTIME_CHANNEL, type: 'data-file', requestId, path, answer}, transfer);
    },
    /** @sideEffect Forgets every lock, and answers nothing more. */
    dispose: (): void => {
      state.isDisposed = true;
      filesByRun.clear();
    }
  };
}

/*
 * Helpers.
 */

function readPin(files: Readonly<Record<string, string>> | undefined, path: string): string | undefined {
  return files !== undefined && Object.hasOwn(files, path) ? files[path] : undefined;
}

/** @sideEffect Reads the store. */
async function computeAnswer(
  readFile: ((sha256: string) => Promise<FileAnswer>) | undefined,
  sha256: string,
  path: string
): Promise<DataFileAnswer | undefined> {
  if (readFile === undefined) {
    return {outcome: 'refused', message: PUBLISHED_PAGE_READS_NO_FILES};
  }
  const stored = await readStored(readFile, sha256, path);
  if (stored === undefined) {
    return undefined;
  }
  if (stored.kind === 'moved') {
    return {outcome: 'moved'};
  }
  if (stored.kind === 'refused') {
    return {outcome: 'refused', message: stored.message.slice(0, MAX_ERROR_LENGTH)};
  }
  return checkBytes(stored.bytes, sha256);
}

/** The file, or why it can't go: past the ceiling, or not the bytes the lock pins. */
async function checkBytes(bytes: Uint8Array<ArrayBufferLike>, sha256: string): Promise<DataFileAnswer> {
  if (bytes.byteLength > MAX_DATA_FILE_BYTES) {
    return {outcome: 'too-large'};
  }
  // A copy, so the store keeps its own bytes whole for its next read.
  const buffer = bytes.slice().buffer;
  if ((await computeSha256(buffer, 'hex')) !== sha256) {
    return {outcome: 'mismatch'};
  }
  return {outcome: 'file', sha256, bytes: buffer};
}

/** @sideEffect Reads the store, and logs a failure, which leaves the read unanswered. */
async function readStored(
  readFile: (sha256: string) => Promise<FileAnswer>,
  sha256: string,
  path: string
): Promise<FileAnswer | undefined> {
  try {
    return await readFile(sha256);
  } catch (error) {
    console.error(`The notebook's store failed to read \`${path}\`.`, error);
    return undefined;
  }
}
