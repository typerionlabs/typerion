/*
 * A cell reads its notebook's files by the paths the lock lists, such as `data/stars.csv`. The sandbox
 * has no store of its own, so it asks the host for each file, and keeps the bytes the host checked for
 * as long as the runtime lives.
 */

import {findDataPathProblem} from '@typerionlabs/format/schemas';
import {computeSha256} from '@typerionlabs/python/hash';

import {
  describeLargeFile,
  describeLateFile,
  describeMiscasedFile,
  describeMismatchedFile,
  describeMovedFile,
  describeReadOnlyFile,
  describePackageFetch,
  describeRefusedFile,
  describeUnlistedFile,
  describeUnnamedFile
} from '#/dataFileSentences.ts';
import {BUILTIN_DATA_FILES} from '#/sandbox/builtinData.ts';
import {STALL_MS} from '#/sandbox/moduleLoad.ts';
import {wordUnreadRead} from '#/sandbox/urlReads.ts';
import {PACKAGE_ORIGIN} from '#/schemas/messages.ts';
import type {HostMessage, ReadDataFileMessage} from '#/schemas/messages.ts';

/*
 * Types.
 */

type DataFileMessage = Extract<HostMessage, {readonly type: 'data-file'}>;

type PendingRead = {
  readonly path: string;
  readonly sha256: string;
  readonly resolve: (bytes: Uint8Array<ArrayBuffer>) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
};

/** A listed file a cell names, with the bytes the host checked against the lock's SHA-256. */
export type NamedDataFile = {readonly path: string; readonly bytes: Uint8Array<ArrayBuffer>};

/** The files one run's lock lists, by path to SHA-256, and those of them a cell names. */
export type NamedDataFiles = {
  readonly listed: Readonly<Record<string, string>>;
  readonly named: readonly NamedDataFile[];
};

/** The listed files a source names as literals, up to the first that matches one only ignoring case. */
type ScannedLiterals = {readonly named: readonly string[]; readonly miscased: string | undefined};

/** What a SQL query needs of the notebook's files. */
export type DataFileReader = {
  /**
   * The file's bytes, shared with every other reader, so a caller that hands them on copies them.
   * @throws With the sentence an author reads when the file can't be had.
   */
  readonly read: (path: string) => Promise<Uint8Array<ArrayBuffer>>;
  readonly listPaths: () => readonly string[];
};

export type DataFileScope = DataFileReader & {
  /**
   * Starts loading each listed file the source names as a literal, so it's there when the cell asks.
   * Returns the sentence a cell fails with when a literal matches a listed path only ignoring case.
   * @sideEffect Asks the host for files not yet loaded.
   */
  readonly warm: (source: string) => string | undefined;
  /**
   * Reads literal paths for a native lane. Imported notebooks admit built-ins alone, so an import
   * cannot read the root notebook's private files or replace bundled data with a root override.
   * @throws With the sentence for a literal that matches a listed path only ignoring case, or for a
   * file that can't be had.
   */
  readonly readNamed: (source: string, ownership: 'notebook' | 'builtin') => Promise<NamedDataFiles>;
  /**
   * A cell's own `fetch`: a request for a path inside `data/`, as a string, a `URL` or a `Request`,
   * reads the notebook's file, and every other request goes to the page's `fetch` as it came.
   */
  readonly fetch: typeof fetch;
};

export type DataFiles = {
  /** @sideEffect Updates the page guard's listing and forgets cached files it no longer lists. */
  readonly setRun: (runId: number, files: Readonly<Record<string, string>>) => DataFileScope;
  /** @sideEffect Settles the read the host answered. */
  readonly answer: (message: Extract<HostMessage, {readonly type: 'data-file'}>) => void;
  /**
   * Refuses notebook-file requests from packages. Built-in data without a locked override may reach
   * the sandbox server.
   * @sideEffect Replaces `target.fetch`.
   */
  readonly guardFetch: (target: {fetch: typeof fetch}) => void;
};

/*
 * Constants.
 */

/** The root notebook's own files. An imported notebook's will have an owner of their own. */
const ROOT_OWNER = 'root';

const NO_FILES: Readonly<Record<string, string>> = {};

/** A path a cell writes as a quoted literal, with or without a leading `./` or `/`. */
const DATA_LITERAL = /(['"`])((?:\.\/|\/)?data\/[A-Za-z0-9._/-]+)\1/g;

const CURRENT_FOLDER = './';

/** The notebook's `data/` folder by its absolute path, which Python's and R's `/data` link also reads. */
const ROOTED_DATA_FOLDER = '/data/';

const ROOT_FOLDER = '/';

const READ_METHOD = 'GET';

/** Answers a file's headers with no body. */
const HEAD_METHOD = 'HEAD';

/** A stack frame's function, in Chromium's `at name (url)` and in WebKit's and Firefox's `name@url`. */
const FRAME_FUNCTION = /^\s*(?:at\s+(?:async\s+)?([\w$.]+)\s+\(|([\w$.]+)@)/;

/** How a cell's frames show in a stack, by its module's source URL. */
const CELL_FRAME = 'cell:';

/**
 * The notebook's files as one run's lock lists them. `ask` posts a request to the host on the runtime's
 * channel.
 * @sideEffect Holds a timer for each read the host hasn't answered.
 */
export function createDataFiles(
  ask: (request: Omit<ReadDataFileMessage, 'channel' | 'type'>) => void,
  pageFetch: typeof fetch
): DataFiles {
  const state: {files: Readonly<Record<string, string>>; nextRequestId: number} = {
    files: {},
    nextRequestId: 0
  };
  const loaded = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();
  const pending = new Map<number, PendingRead>();
  const request = (runId: number, path: string, sha256: string): Promise<Uint8Array<ArrayBuffer>> =>
    new Promise((resolve, reject) => {
      const requestId = state.nextRequestId;
      state.nextRequestId += 1;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error(describeLateFile(path)));
      }, STALL_MS);
      pending.set(requestId, {path, sha256, resolve, reject, timer});
      ask({requestId, runId, path});
    });
  const createScope = (runId: number, files: Readonly<Record<string, string>>): DataFileScope => {
    const listPaths = (): readonly string[] => Object.keys(files);
    const read = (
      written: string,
      ownership: 'notebook' | 'builtin' = 'notebook'
    ): Promise<Uint8Array<ArrayBuffer>> => {
      const listed = ownership === 'notebook' ? files : NO_FILES;
      const path = normalizeDataPath(written);
      const isBuiltin = !Object.hasOwn(listed, path) && Object.hasOwn(BUILTIN_DATA_FILES, path);
      const sha256 = isBuiltin ? BUILTIN_DATA_FILES[path] : listed[path];
      if (sha256 === undefined || (!isBuiltin && !Object.hasOwn(listed, path))) {
        return Promise.reject(new Error(describeMissingFile(written, path, listPaths())));
      }
      const key = computeCacheKey(ROOT_OWNER, path, sha256);
      const known = loaded.get(key);
      if (known !== undefined) {
        return known;
      }
      const bytes = isBuiltin ? readBuiltinFile(path, sha256, pageFetch) : request(runId, path, sha256);
      loaded.set(key, bytes);
      // A failed read asks again next time, since the cause, such as a reload, may have passed.
      bytes.catch(() => {
        if (loaded.get(key) === bytes) {
          loaded.delete(key);
        }
      });
      return bytes;
    };
    return {
      read,
      listPaths,
      warm: source => {
        const {named, miscased} = scanDataLiterals(source, files);
        for (const path of named) {
          // The cell's own read reports a failure, where it can say which line asked.
          read(path).catch(() => undefined);
        }
        return miscased;
      },
      readNamed: async (source, ownership) => {
        const listed = ownership === 'notebook' ? files : NO_FILES;
        const available = {...BUILTIN_DATA_FILES, ...listed};
        const {named, miscased} = scanDataLiterals(source, available);
        if (miscased !== undefined) {
          throw new Error(miscased);
        }
        return {
          listed: Object.fromEntries(
            named.map(path => [path, available[path]]).concat(Object.entries(listed))
          ),
          named: await Promise.all(named.map(async path => ({path, bytes: await read(path, ownership)})))
        };
      },
      fetch: (input, init) => {
        const written = readDataPath(input);
        if (written === undefined) {
          return wordUnreadRead(pageFetch(input, init), input);
        }
        const method = readMethod(input, init);
        if (method !== READ_METHOD && method !== HEAD_METHOD) {
          return Promise.reject(new Error(describeReadOnlyFile(normalizeDataPath(written))));
        }
        return read(written).then(bytes => new Response(method === HEAD_METHOD ? null : bytes.slice()));
      }
    };
  };
  return {
    setRun: (runId, files) => {
      state.files = files;
      const kept = new Set(
        Object.entries(files).map(([path, sha256]) => computeCacheKey(ROOT_OWNER, path, sha256))
      );
      for (const key of loaded.keys()) {
        if (!kept.has(key)) {
          loaded.delete(key);
        }
      }
      return createScope(runId, files);
    },
    answer: message => {
      const read = pending.get(message.requestId);
      if (read === undefined || read.path !== message.path) {
        return;
      }
      pending.delete(message.requestId);
      clearTimeout(read.timer);
      settleRead(read, message.answer);
    },
    guardFetch: target => {
      const guarded = target.fetch;
      target.fetch = (input, init) => {
        const written = readDataPath(input);
        if (written !== undefined) {
          const path = normalizeDataPath(written);
          if (Object.hasOwn(state.files, path)) {
            return Promise.reject(new Error(describePackageFetch(path, readPackageCall(new Error().stack))));
          }
          if (Object.hasOwn(BUILTIN_DATA_FILES, path)) {
            return wordUnreadRead(guarded.call(target, input, init), input);
          }
          return Promise.reject(new Error(describeMissingFile(written, path, Object.keys(state.files))));
        }
        return wordUnreadRead(guarded.call(target, input, init), input);
      };
    }
  };
}

/*
 * Helpers.
 */

/** `./data/x.csv` and `/data/x.csv` name the same file as `data/x.csv`, which is how the lock spells it. */
export function normalizeDataPath(path: string): string {
  if (path.startsWith(CURRENT_FOLDER)) {
    return path.slice(CURRENT_FOLDER.length);
  }
  return path.startsWith(ROOTED_DATA_FOLDER) ? path.slice(ROOT_FOLDER.length) : path;
}

/**
 * The sentence for a file a cell's language failed to open: `undefined` for a path outside the
 * notebook's `data/` folder, such as `/notebook/data/x.csv` or a URL, which keeps the language's own
 * error.
 * @param written The path as the cell's code gave it. @param listed The lock's paths.
 */
export function describeUnopenedFile(written: string, listed: readonly string[]): string | undefined {
  if (!checkIsDataPath(written)) {
    return undefined;
  }
  const path = normalizeDataPath(written);
  return listed.includes(path) ? describeUnnamedFile(path) : describeMissingFile(written, path, listed);
}

/** Whether `path` is relative and names a file inside the notebook's `data/` folder. */
export function checkIsDataPath(path: string): boolean {
  return URL.parse(path) === null && findDataPathProblem(normalizeDataPath(path)) === undefined;
}

/**
 * The package function that made the request, read off the frame just above the cell's own, or
 * `undefined` when the stack doesn't name one.
 */
export function readPackageCall(stack: string | undefined): string | undefined {
  const lines = (stack ?? '').split('\n');
  const cellFrame = lines.findIndex(line => line.includes(CELL_FRAME));
  const caller = cellFrame > 0 ? lines[cellFrame - 1] : undefined;
  if (caller === undefined || !caller.includes(PACKAGE_ORIGIN)) {
    return undefined;
  }
  const match = FRAME_FUNCTION.exec(caller);
  return match?.[1] ?? match?.[2];
}

/** @sideEffect Fetches built-in data from the sandbox and checks its pinned bytes. */
async function readBuiltinFile(
  path: string,
  sha256: string,
  pageFetch: typeof fetch
): Promise<Uint8Array<ArrayBuffer>> {
  const response = await pageFetch(`/${path}`, {credentials: 'omit', redirect: 'error'});
  if (!response.ok) {
    throw new Error(`Sandbox data ${path} did not load: ${response.status}.`);
  }
  const bytes = await response.arrayBuffer();
  if ((await computeSha256(bytes, 'hex')) !== sha256) {
    throw new Error(`Sandbox data ${path} does not match its pinned SHA-256.`);
  }
  return new Uint8Array(bytes);
}

function readFolderPath(url: URL): string | undefined {
  const folder = new URL(CURRENT_FOLDER, document.baseURI);
  const isPlain = url.origin === folder.origin && url.search === '' && url.hash === '';
  const path = isPlain ? readPagePath(url.pathname, folder.pathname) : undefined;
  return path !== undefined && findDataPathProblem(path) === undefined ? path : undefined;
}

/** A pathname under the page's folder, or under `/data/`, as the lock spells it. */
function readPagePath(pathname: string, folderPath: string): string | undefined {
  if (pathname.startsWith(folderPath)) {
    return pathname.slice(folderPath.length);
  }
  return pathname.startsWith(ROOTED_DATA_FOLDER) ? normalizeDataPath(pathname) : undefined;
}

/**
 * The path a request names inside the notebook's `data/` folder, as the cell wrote it, or `undefined`
 * for any other request. A string is a relative path, a `/data/…` path or an absolute URL. A `URL` or
 * `Request` counts when it has this page's origin, no query or fragment, and a pathname under `/data/` or
 * under the folder a relative `data/…` resolves in, which is the page's base URL (`document.baseURI`),
 * the base a relative `fetch` uses. Either way it reads the lock's file, never the origin's. The
 * cell's `import.meta.url` is a `blob:` URL, which no relative path resolves against.
 */
function readDataPath(input: Parameters<typeof fetch>[0]): string | undefined {
  if (typeof input === 'string') {
    const absolute = URL.parse(input);
    if (absolute !== null) {
      return readFolderPath(absolute);
    }
    return checkIsDataPath(input) ? input : undefined;
  }
  if (input instanceof URL) {
    return readFolderPath(input);
  }
  return input instanceof Request ? readFolderPath(new URL(input.url)) : undefined;
}

/** The method `fetch` would send: `init` wins over a `Request`, and a bare URL is a `GET`. */
function readMethod(input: Parameters<typeof fetch>[0], init: RequestInit | undefined): string {
  const requested = init?.method ?? (input instanceof Request ? input.method : READ_METHOD);
  return requested.toUpperCase();
}

function scanDataLiterals(source: string, files: Readonly<Record<string, string>>): ScannedLiterals {
  const named = new Set<string>();
  for (const [, , written = ''] of source.matchAll(DATA_LITERAL)) {
    const path = normalizeDataPath(written);
    if (findDataPathProblem(path) !== undefined) {
      continue;
    }
    if (Object.hasOwn(files, path)) {
      named.add(path);
      continue;
    }
    const listed = findListedSpelling(path, Object.keys(files));
    if (listed !== undefined) {
      return {named: [...named], miscased: describeMiscasedFile(written, listed)};
    }
  }
  return {named: [...named], miscased: undefined};
}

function computeCacheKey(owner: string, path: string, sha256: string): string {
  return JSON.stringify([owner, path, sha256]);
}

/** @sideEffect Settles `read` by the host's answer. */
function settleRead(read: PendingRead, answer: DataFileMessage['answer']): void {
  if (answer.outcome === 'file' && answer.sha256 === read.sha256) {
    read.resolve(new Uint8Array(answer.bytes));
    return;
  }
  read.reject(new Error(describeAnswer(read.path, answer)));
}

function describeAnswer(path: string, answer: DataFileMessage['answer']): string {
  switch (answer.outcome) {
    case 'file':
    case 'mismatch':
      return describeMismatchedFile(path);
    case 'moved':
      return describeMovedFile(path);
    case 'refused':
      return describeRefusedFile(path, answer.message);
    case 'unlisted':
      return describeUnlistedFile(path);
    case 'too-large':
      return describeLargeFile(path);
  }
}

function describeMissingFile(written: string, path: string, listed: readonly string[]): string {
  const spelling = findListedSpelling(path, listed);
  return spelling === undefined ? describeUnlistedFile(path) : describeMiscasedFile(written, spelling);
}

/** The lock's path that differs from `path` only in case, which the lock allows at most one of. */
function findListedSpelling(path: string, listed: readonly string[]): string | undefined {
  const folded = path.toLowerCase();
  return listed.find(candidate => candidate.toLowerCase() === folded);
}
