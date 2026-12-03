import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

/*
 * Constants.
 */

const CDN_ORIGIN = 'https://esm.sh';
const MAX_REDIRECTS = 20;
const MAX_ENTRY_BYTES = 8_000_000;
const SECOND_MS = 1000;
const UNUSED_MS = 90 * 24 * 60 * 60 * SECOND_MS;
const CACHE_FILE = /^[a-f0-9]{64}\.cache$/;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/*
 * Helpers.
 */

/**
 * Caches esm.sh's declarations and resolution headers for their HTTP freshness lifetime. Redirects
 * keep their own lifetime, so a range never inherits its pinned destination's immutable policy.
 * @sideEffect Creates and prunes the declaration cache. The returned fetch reads and writes it.
 */
export async function createDeclarationFetch(root: string, fetchFile: typeof fetch): Promise<typeof fetch> {
  const directory = join(root, 'npm-types');
  await mkdir(directory, {recursive: true});
  await removeUnusedEntries(directory);

  const readResponse = async (request: Request): Promise<Response> => {
    const path = join(directory, `${hash(`${request.method} ${request.url}`)}.cache`);
    const cached = await readEntry(path);
    if (cached !== undefined) {
      return cached;
    }
    const started = Date.now();
    const response = await fetchFile(new Request(request, {redirect: 'manual'}));
    const expires = computeExpiry(response.headers, started);
    if (expires > Date.now() && (response.ok || REDIRECT_STATUSES.has(response.status))) {
      return cacheResponse(path, response, request.url, expires, request.method);
    }
    return response;
  };

  const follow = async (request: Request, redirects: number): Promise<Response> => {
    if (!checkIsCacheableRequest(request)) {
      return fetchFile(request);
    }
    const response = await readResponse(request);
    const location = response.headers.get('location');
    if (!REDIRECT_STATUSES.has(response.status) || location === null) {
      return response;
    }
    if (redirects >= MAX_REDIRECTS) {
      throw new Error(`Too many esm.sh redirects for ${request.url}.`);
    }
    await response.body?.cancel();
    return follow(new Request(new URL(location, request.url), request), redirects + 1);
  };

  return (input, init) => follow(new Request(input, init), 0);
}

function checkIsCacheableRequest(request: Request): boolean {
  const url = new URL(request.url);
  return (
    url.origin === CDN_ORIGIN &&
    url.username === '' &&
    url.password === '' &&
    (request.method === 'HEAD' || request.method === 'GET') &&
    !request.headers.has('authorization') &&
    !request.headers.has('range')
  );
}

/** Uses the original response's age, not the redirected destination's cache policy. */
function computeExpiry(headers: Headers, started: number): number {
  const policy = headers.get('cache-control') ?? '';
  if (/\b(?:no-store|no-cache|private)\b/i.test(policy)) {
    return 0;
  }
  const seconds = Number(/(?:^|,)\s*max-age\s*=\s*"?(\d+)"?/i.exec(policy)?.[1] ?? 0);
  const age = Number(headers.get('age') ?? 0) * SECOND_MS;
  const date = Date.parse(headers.get('date') ?? '');
  const apparentAge = Number.isNaN(date) ? 0 : Math.max(0, started - date);
  return started + seconds * SECOND_MS - Math.max(age, apparentAge);
}

/** @sideEffect Reads and touches a hash-verified response. Corrupt and expired entries are misses. */
async function readEntry(path: string): Promise<Response | undefined> {
  try {
    const bytes = await readFile(path);
    const separator = bytes.indexOf(10);
    const payload = bytes.subarray(separator + 1);
    if (separator !== 64 || hash(payload) !== bytes.subarray(0, separator).toString()) {
      return undefined;
    }
    const headerEnd = payload.indexOf('\n\n');
    if (headerEnd < 0) {
      return undefined;
    }
    const [expiry, statusText, url, ...headerLines] = payload.subarray(0, headerEnd).toString().split('\n');
    const status = Number(statusText);
    if (Number(expiry) <= Date.now() || !Number.isFinite(Number(expiry)) || url === undefined) {
      return undefined;
    }
    const headers = new Headers(
      headerLines.map(line => {
        const colon = line.indexOf(':');
        return [line.slice(0, colon), line.slice(colon + 1).trim()];
      })
    );
    const body = payload.subarray(headerEnd + 2);
    const response = new Response(body.length === 0 ? undefined : body, {status, headers});
    Object.defineProperty(response, 'url', {value: url});
    const now = new Date();
    await utimes(path, now, now);
    return response;
  } catch {
    return undefined;
  }
}

/**
 * Records only bytes the compiler reads, so its byte budget and cancellation still stop downloads.
 * @sideEffect Writes a complete response after its consumer reaches the end of the stream.
 */
async function cacheResponse(
  path: string,
  response: Response,
  url: string,
  expires: number,
  method: string
): Promise<Response> {
  if (method === 'HEAD' || REDIRECT_STATUSES.has(response.status) || response.body === null) {
    await writeEntry(path, response, url, expires, method, Buffer.alloc(0));
    return response;
  }
  if (Number(response.headers.get('content-length')) > MAX_ENTRY_BYTES) {
    return response;
  }
  const chunks: Uint8Array[] = [];
  const size = {bytes: 0};
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size.bytes += chunk.byteLength;
        if (size.bytes <= MAX_ENTRY_BYTES) {
          chunks.push(chunk);
        } else {
          chunks.length = 0;
        }
        controller.enqueue(chunk);
      },
      async flush() {
        if (size.bytes <= MAX_ENTRY_BYTES) {
          await writeEntry(path, response, url, expires, method, Buffer.concat(chunks, size.bytes));
        }
      }
    })
  );
  const streamed = new Response(body, {status: response.status, headers: response.headers});
  Object.defineProperty(streamed, 'url', {value: response.url || url});
  return streamed;
}

/** @sideEffect Atomically writes a complete response, with a hash over its metadata and body. */
async function writeEntry(
  path: string,
  response: Response,
  url: string,
  expires: number,
  method: string,
  body: Buffer
): Promise<void> {
  // Fetch has already decoded transfer encodings. The stored length describes these decoded bytes.
  const headers = new Headers(response.headers);
  headers.delete('content-encoding');
  headers.delete('transfer-encoding');
  if (method === 'GET') {
    headers.set('content-length', String(body.length));
  }
  const metadata = [
    String(expires),
    String(response.status),
    response.url || url,
    ...[...headers].map(([name, value]) => `${name}: ${value}`)
  ].join('\n');
  const payload = Buffer.concat([Buffer.from(`${metadata}\n\n`), body]);
  const part = `${path}.${randomUUID()}.part`;
  try {
    await writeFile(part, Buffer.concat([Buffer.from(`${hash(payload)}\n`), payload]), {flag: 'wx'});
    await rename(part, path);
  } finally {
    await rm(part, {force: true});
  }
}

/** @sideEffect Once per CLI run, removes only cache entries and interrupted writes unused for 90 days. */
async function removeUnusedEntries(directory: string): Promise<void> {
  const entries = await readdir(directory, {withFileTypes: true});
  await Promise.all(
    entries
      .filter(
        entry =>
          entry.isFile() &&
          (CACHE_FILE.test(entry.name) || /^[a-f0-9]{64}\.cache\.[\w-]+\.part$/.test(entry.name))
      )
      .map(async entry => {
        const path = join(directory, entry.name);
        const details = await stat(path).catch(() => undefined);
        if (details !== undefined && details.mtimeMs < Date.now() - UNUSED_MS) {
          await rm(path, {force: true}).catch(() => {});
        }
      })
  );
}

function hash(bytes: string | Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}
