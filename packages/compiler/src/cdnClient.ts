import ky from 'ky';
import type {KyInstance} from 'ky';

/*
 * Types.
 */

/**
 * A declaration file as esm.sh served it, or why there's none to read. `refused` is a body the caller's
 * budget stopped partway, which isn't cached, since another caller's budget may fit it.
 */
export type CdnFile =
  | {readonly kind: 'file'; readonly finalUrl: string; readonly text: string}
  | {readonly kind: 'absent'}
  | {readonly kind: 'too-large'}
  | {readonly kind: 'refused'};

/**
 * The caller's budget for one file: `admit` answers, as the request is about to start, whether it may,
 * and `charge` takes each part of the body as it arrives, or answers `false` to stop reading it.
 */
export type FileBudget = {
  readonly admit: () => boolean;
  readonly charge: (bytes: number) => boolean;
};

/**
 * The one way type acquisition reaches esm.sh. It outlives an acquisition, so one that starts over,
 * because a lock moved a version, reads its files from the cache rather than the network.
 */
export type CdnClient = {
  /** Asks esm.sh about a package. Rejects when the request fails or takes too long. */
  readonly head: (url: string) => Promise<Response>;
  /**
   * A declaration file, fetched once per URL. A fetch this call starts waits for a free request, asks
   * `budget` to admit it then, and charges its body to `budget` as it arrives. Rejects when the request
   * fails, takes too long, or esm.sh fails for now, so the next acquisition asks again.
   */
  readonly getFile: (url: string, budget: FileBudget) => Promise<CdnFile>;
  /**
   * Keeps the files at `urls` cached however long ago they were read, since the acquisition that wrote
   * them reads them again. A later call replaces the set, as a new acquisition replaces the old.
   */
  readonly hold: (urls: ReadonlySet<string>) => void;
};

// `chars` stays 0 while the fetch is in flight, and an entry in flight is never evicted.
type CacheEntry = {readonly file: Promise<CdnFile>; chars: number};

/*
 * Constants.
 */

export const CDN_ORIGIN = 'https://esm.sh';

/** The answers that mean there's no such package or file, as opposed to a CDN that failed for now. */
export const MISSING_STATUSES: ReadonlySet<number> = new Set([404, 410]);

/**
 * How many times a declaration file is fetched before its package is called unreachable, and the wait
 * between tries. Retrying here deliberately breaks the app-wide rule that only TanStack Query retries:
 * Firefox sometimes fails a single fetch in a thousand-file crawl (about one load in ten), and a
 * second try has always succeeded. Only a network failure is tried again: a response, even an error
 * status, is final.
 */
const FETCH_ATTEMPTS = 3;
const FETCH_RETRY_MS = 200;

/**
 * How long one request may take before it counts as a network failure. A CDN that accepts a connection
 * and never answers would otherwise hold the check open for good.
 */
const FETCH_TIMEOUT_MS = 30_000;

/** Requests in flight at once, so a package that references thousands of files can't flood the page. */
const MAX_CONCURRENT_REQUESTS = 32;

/** The largest declaration file read. The largest seen in a popular package is csstype's 0.9 MB. */
const MAX_FILE_BYTES = 8_000_000;

/**
 * The cache's ceiling, as the characters of the files it holds. Past it, the files read longest ago go
 * first, so a long editing session doesn't keep every package it ever imported.
 */
const MAX_CACHE_CHARS = 64_000_000;

/**
 * Characters that would end the string literal a declaration file's path is written into, or the line
 * it's on.
 */
const UNSAFE_PATH_PATTERN = /['"\\\n\r]/;

/**
 * @sideEffect The returned client fetches from esm.sh and caches the declaration files it fetched.
 */
export function createCdnClient(fetchFile: typeof fetch): CdnClient {
  const cdn = createCdnFetcher(fetchFile);
  const runLimited = createLimiter(MAX_CONCURRENT_REQUESTS);
  // In the order they were last read, so the first is the one read longest ago.
  const entryByUrl = new Map<string, CacheEntry>();
  // `let` because each settled file adds its length and each evicted one takes it away.
  let cachedChars = 0;
  // `let` because each acquisition replaces the set it holds.
  let heldUrls: ReadonlySet<string> = new Set();

  const evict = (): void => {
    for (const [url, entry] of entryByUrl) {
      if (cachedChars <= MAX_CACHE_CHARS) {
        return;
      }
      if (entry.chars > 0 && !heldUrls.has(url)) {
        entryByUrl.delete(url);
        cachedChars -= entry.chars;
      }
    }
  };

  return {
    head: url => runLimited(() => withDeadline(url, async signal => cdn.head(url, {signal}))),
    getFile: (url, budget) => {
      const known = entryByUrl.get(url);
      if (known !== undefined) {
        entryByUrl.delete(url);
        entryByUrl.set(url, known);
        return known.file;
      }
      // A budget spent while the request waited for its turn fetches nothing.
      const file = runLimited(async (): Promise<CdnFile> => {
        if (!budget.admit()) {
          return {kind: 'refused'};
        }
        return withDeadline(url, signal => fetchDeclaration(cdn, url, signal, budget.charge));
      });
      const entry: CacheEntry = {file, chars: 0};
      entryByUrl.set(url, entry);
      file.then(
        settled => {
          if (entryByUrl.get(url) !== entry) {
            return;
          }
          if (settled.kind === 'refused') {
            entryByUrl.delete(url);
          } else {
            // An answer with no text still costs an entry, so it counts as one character.
            entry.chars = Math.max(settled.kind === 'file' ? settled.text.length : 0, 1);
            cachedChars += entry.chars;
            evict();
          }
        },
        () => {
          // A fetch that failed is forgotten, so the next acquisition tries the file again.
          if (entryByUrl.get(url) === entry) {
            entryByUrl.delete(url);
          }
        }
      );
      return file;
    },
    hold: urls => {
      heldUrls = urls;
      evict();
    }
  };
}

/*
 * Helpers.
 */

/**
 * `reference` resolved against `base` when it names a declaration file on esm.sh over HTTPS, or
 * `undefined`. Any other host or scheme is refused, since a declaration file names its references
 * itself, and so are credentials, a query, a fragment, and a path that couldn't be written into a
 * string literal.
 */
export function readCdnUrl(reference: string, base?: string): string | undefined {
  const url = parseUrl(reference, base);
  const isCdn =
    url !== undefined &&
    url.protocol === 'https:' &&
    url.origin === CDN_ORIGIN &&
    url.username === '' &&
    url.password === '' &&
    url.search === '' &&
    url.hash === '';
  if (!isCdn) {
    return undefined;
  }
  return UNSAFE_PATH_PATTERN.test(url.pathname) ? undefined : url.href;
}

function parseUrl(reference: string, base: string | undefined): URL | undefined {
  try {
    return new URL(reference, base);
  } catch {
    return undefined;
  }
}

/**
 * ky over `fetchFile`. Every status comes back as a response, never retried, since a missing file is an
 * answer. The deadline's signal is the only timeout, because ky's own stops short of the body, which
 * this module reads itself to cap it as it streams.
 */
function createCdnFetcher(fetchFile: typeof fetch): KyInstance {
  return ky.create({
    fetch: fetchFile,
    throwHttpErrors: false,
    timeout: false,
    retry: {
      limit: FETCH_ATTEMPTS - 1,
      methods: ['get'],
      delay: () => FETCH_RETRY_MS
    }
  });
}

/** @sideEffect Async I/O. */
async function fetchDeclaration(
  cdn: KyInstance,
  url: string,
  signal: AbortSignal,
  charge: FileBudget['charge']
): Promise<CdnFile> {
  const response = await cdn.get(url, {signal});
  if (MISSING_STATUSES.has(response.status)) {
    return {kind: 'absent'};
  }
  if (!response.ok) {
    throw new Error(`esm.sh answered ${response.status} for ${url}.`);
  }
  // A redirect that left esm.sh brings nothing the program can hold. Redirects are followed rather than
  // refused, since esm.sh redirects a version range to its exact version, and a browser hides a manual
  // redirect's target, so only the final URL can be checked.
  const finalUrl = readCdnUrl(response.url || url);
  if (finalUrl === undefined) {
    return {kind: 'absent'};
  }
  const body = await readBodyWithin(response, MAX_FILE_BYTES, charge);
  return body.kind === 'text' ? {kind: 'file', finalUrl, text: body.text} : body;
}

/**
 * The body as text, charged to `charge` as it arrives. Stops reading once it passes `maxBytes`, or once
 * `charge` refuses more.
 * @sideEffect Async: reads, and may cancel, the body.
 */
async function readBodyWithin(
  response: Response,
  maxBytes: number,
  charge: FileBudget['charge']
): Promise<{readonly kind: 'text'; readonly text: string} | {readonly kind: 'too-large' | 'refused'}> {
  const declaredLength = Number(response.headers.get('content-length'));
  const body = response.body ?? undefined;
  if (declaredLength > maxBytes) {
    await body?.cancel();
    return {kind: 'too-large'};
  }
  if (body === undefined) {
    const text = await response.text();
    return readWhole(text, maxBytes, charge);
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parts: string[] = [];
  // `let` because each chunk adds its length.
  let byteCount = 0;
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    byteCount += chunk.value.byteLength;
    const refusal = refuseChunk(byteCount, maxBytes, charge, chunk.value.byteLength);
    if (refusal !== undefined) {
      await reader.cancel();
      return {kind: refusal};
    }
    parts.push(decoder.decode(chunk.value, {stream: true}));
  }
  return {kind: 'text', text: [...parts, decoder.decode()].join('')};
}

function refuseChunk(
  byteCount: number,
  maxBytes: number,
  charge: FileBudget['charge'],
  chunkBytes: number
): 'too-large' | 'refused' | undefined {
  if (byteCount > maxBytes) {
    return 'too-large';
  }
  return charge(chunkBytes) ? undefined : 'refused';
}

/** A body read whole, from a response without a stream, judged as a streamed one would be. */
function readWhole(
  text: string,
  maxBytes: number,
  charge: FileBudget['charge']
): {readonly kind: 'text'; readonly text: string} | {readonly kind: 'too-large' | 'refused'} {
  if (text.length > maxBytes) {
    return {kind: 'too-large'};
  }
  return charge(text.length) ? {kind: 'text', text} : {kind: 'refused'};
}

/**
 * `request`, aborted once it has taken `FETCH_TIMEOUT_MS`, retries and body included.
 * @sideEffect Async: runs `request`.
 */
async function withDeadline<T>(url: string, request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`${url} took longer than ${FETCH_TIMEOUT_MS} ms.`));
  }, FETCH_TIMEOUT_MS);
  try {
    return await request(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs at most `limit` tasks at once, starting the rest in the order they came. */
function createLimiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  const waiting: (() => void)[] = [];
  // `let` because a task that starts with a free slot takes one, and one that ends with none waiting
  // gives it back.
  let running = 0;
  return async task => {
    if (running >= limit) {
      // A task that ends hands its slot straight to this one, so no newcomer can take it in between.
      await new Promise<void>(start => waiting.push(start));
    } else {
      running += 1;
    }
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next === undefined) {
        running -= 1;
      } else {
        next();
      }
    }
  };
}
