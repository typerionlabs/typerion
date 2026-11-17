/*
 * A runtime Worker's reads of its pinned runtime files. Once the frame hands the Worker a port, each
 * file the runtime files list names comes from this notebook's Cache Storage, or else from the frame,
 * which asks the shared origin or reads the CDN. Without a port, every file comes from its CDN.
 */

import type {CheckedFileReader} from '@typerionlabs/python/distribution';
import * as v from 'valibot';

import {RUNTIME_FILES} from '#/runtimeFiles.ts';
import type {RuntimeFile} from '#/runtimeFiles.ts';
import {fetchPinnedFile} from '#/sandbox/pinnedFiles.ts';
import type {PinnedFile} from '#/sandbox/pinnedFiles.ts';
import {createRuntimeFileCache} from '#/sandbox/runtimeFileCache.ts';
import type {RuntimeFileCache} from '#/sandbox/runtimeFileCache.ts';
import {runtimeFileAnswerSchema} from '#/schemas/runtimeFiles.ts';
import type {RuntimeFileRequest} from '#/schemas/runtimeFiles.ts';

/*
 * Types.
 */

export type WorkerRuntimeFiles = {
  /** A pinned file's bytes, checked in this Worker. */
  readonly readPinnedFile: (file: PinnedFile) => Promise<ArrayBuffer>;
  /**
   * `readPinnedFile` once the frame has handed over its port, for a loader that would otherwise hash
   * the same bytes again, or undefined before, so the loader fetches and checks as it always has.
   */
  readonly readCheckedFile: () => CheckedFileReader | undefined;
};

export type WorkerScope = Pick<typeof globalThis, 'addEventListener' | 'location'> & {
  readonly caches?: CacheStorage;
};

/*
 * Constants.
 */

const FILES_BY_URL: ReadonlyMap<string, RuntimeFile> = new Map(RUNTIME_FILES.map(file => [file.url, file]));

/*
 * Schemas.
 */

/** The lane's request with the port, inside the envelope every lane request travels in. */
const laneRequestSchema = v.object({
  value: v.strictObject({type: v.literal('runtime-files'), port: v.instance(MessagePort)})
});

/**
 * The Worker's runtime files, which take the frame's port whenever it arrives. The frame sends it before
 * any run, so every load sees it.
 * @sideEffect Listens on `scope` for the port.
 */
export function receiveRuntimeFiles(scope: WorkerScope = self): WorkerRuntimeFiles {
  const state: {cache: RuntimeFileCache<RuntimeFile> | undefined} = {cache: undefined};
  scope.addEventListener('message', (event: MessageEvent<unknown>) => {
    const parsed = v.safeParse(laneRequestSchema, event.data);
    if (!parsed.success || state.cache !== undefined) {
      return;
    }
    state.cache = createRuntimeFileCache({
      caches: scope.caches,
      origin: scope.location.origin,
      files: RUNTIME_FILES,
      ask: createFrameAsk(parsed.output.value.port)
    });
  });

  const readListed = (url: string): Promise<ArrayBuffer> | undefined => {
    const file = FILES_BY_URL.get(url);
    return file === undefined ? undefined : state.cache?.read(file);
  };

  const readPinnedFile = (file: PinnedFile): Promise<ArrayBuffer> =>
    readListed(file.url) ?? fetchPinnedFile(file);

  return {
    readPinnedFile,
    readCheckedFile: () => (state.cache === undefined ? undefined : readPinnedFile)
  };
}

/*
 * Helpers.
 */

/**
 * Asks the frame on `port` for each file by its key. The cache checks every answer's hash, since the
 * channel isn't this Worker's alone.
 * @sideEffect Listens and posts on `port`.
 */
function createFrameAsk(port: MessagePort): (file: RuntimeFile) => Promise<ArrayBuffer> {
  const pending = new Map<number, {resolve: (bytes: ArrayBuffer) => void; reject: (error: Error) => void}>();
  const state = {nextId: 0};
  port.addEventListener('message', (event: MessageEvent<unknown>) => {
    const parsed = v.safeParse(runtimeFileAnswerSchema, event.data);
    if (!parsed.success) {
      return;
    }
    const answer = parsed.output;
    const waiting = pending.get(answer.id);
    if (waiting === undefined || 'accepted' in answer || 'progress' in answer) {
      return;
    }
    pending.delete(answer.id);
    if ('bytes' in answer) {
      waiting.resolve(answer.bytes);
      return;
    }
    waiting.reject(new Error(answer.error));
  });
  port.start();
  return file =>
    new Promise((resolve, reject) => {
      const id = state.nextId;
      state.nextId += 1;
      pending.set(id, {resolve, reject});
      port.postMessage({id, key: file.key} satisfies RuntimeFileRequest);
    });
}
