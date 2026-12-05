import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {isAbsolute, join} from 'node:path';

import type {Browser, BrowserContext} from 'playwright';
import {lock} from 'proper-lockfile';
import * as v from 'valibot';

/*
 * Types.
 */

export type TestAssetCache = {
  readonly read: (url: string) => Promise<{
    readonly body: Buffer;
    readonly status: number;
    readonly headers: Record<string, string>;
    readonly finalUrl: string;
    readonly isRedirected: boolean;
  }>;
  readonly report: () => void;
  readonly prune: () => Promise<void>;
};

type Asset = Awaited<ReturnType<TestAssetCache['read']>>;

/*
 * Constants.
 */

/** Vite's separate module loaders must agree on the uncached transport, or nested caches deadlock. */
const FETCH_TRANSPORT = Symbol.for('@typerionlabs/test-assets.fetch');
const CACHE_NAME = 'typerion-test-assets';
const DAY_MS = 86_400_000;
const MAX_UNUSED_MS = 30 * DAY_MS;
const ENTRY_PATTERN = /^[a-f0-9]{64}$/;
const OMITTED_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'set-cookie']);
const HTTP_PROTOCOLS = new Set(['http:', 'https:']);
/** Keep webR's synchronous `blob:` transport in the browser, outside the Playwright bridge. */
const HTTP_REQUESTS = /^https?:\/\//;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const FIXTURE_DOMAINS = [
  'invalid',
  'test',
  'example',
  'localhost',
  'example.com',
  'example.org',
  'example.net'
];

/** Wait for another cache filler, never retry a failed network request. */
const LOCK_RETRIES = {retries: 120, minTimeout: 100, maxTimeout: 1000, factor: 1.1};

const caches = new WeakMap<BrowserContext, TestAssetCache>();
const maintenance = new Map<string, Promise<void>>();
const proxyBrowsers = new WeakSet<Browser>();

/*
 * Schemas.
 */

const cacheRootSchema = v.pipe(v.string(), v.check(isAbsolute));

const cacheModeSchema = v.picklist(['fill', 'strict']);

const entrySchema = v.strictObject({
  url: v.string(),
  finalUrl: v.pipe(v.string(), v.url()),
  isRedirected: v.boolean(),
  sha256: v.pipe(v.string(), v.regex(ENTRY_PATTERN)),
  status: v.number(),
  headers: v.record(v.string(), v.string())
});

/*
 * Helpers.
 */

/** One machine cache, shared across repositories and worktrees. */
export function readAssetsRoot(env: NodeJS.ProcessEnv): string {
  const given = parseCacheDirectory(env.TYPERION_TEST_ASSETS, 'TYPERION_TEST_ASSETS');
  if (given !== undefined) {
    return given;
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Caches', CACHE_NAME);
  }
  const xdg = parseCacheDirectory(env.XDG_CACHE_HOME, 'XDG_CACHE_HOME') ?? join(homedir(), '.cache');
  return join(xdg, CACHE_NAME);
}

/**
 * URL-keyed responses with content-checked bodies. Runtime loaders still verify their own pins.
 * @sideEffect Reads and fills the machine cache. Reports every network miss.
 */
export function createTestAssetCache(
  options: {
    readonly root?: string;
    readonly fetchFile?: typeof fetch;
    readonly report?: (message: string) => void;
    readonly mode?: 'fill' | 'strict';
  } = {}
): TestAssetCache {
  const root = join(options.root ?? readAssetsRoot(process.env), 'http-v1');
  const fetchFile = readFetchTransport(options.fetchFile ?? fetch);
  const report = options.report ?? console.log;
  const mode = parseCacheMode(options.mode ?? process.env.TYPERION_TEST_ASSETS_MODE ?? 'fill');
  const pending = new Map<string, Promise<Asset>>();
  const downloads = new Set<string>();
  const hits = new Set<string>();

  async function read(url: string): Promise<Asset> {
    if (!checkIsTestAsset(new URL(url))) {
      throw new Error(`The test cache does not allow ${url}.`);
    }
    const active = pending.get(url);
    if (active !== undefined) {
      return active;
    }
    const task = load(url).finally(() => pending.delete(url));
    pending.set(url, task);
    return task;
  }

  async function load(url: string): Promise<Asset> {
    await pruneOnce(root, cache.prune);
    const path = join(root, digest(url));
    await mkdir(root, {recursive: true});
    const release = await lock(path, {realpath: false, retries: LOCK_RETRIES});
    try {
      const filled = await readEntry(path, url);
      if (filled !== undefined) {
        hits.add(url);
        return filled;
      }
      if (mode === 'strict') {
        throw new Error(`The strict offline test cache has no fixture for GET ${url}.`);
      }
      downloads.add(url);
      report(`[test-assets] network ${url}`);
      const response = await fetchFile(url);
      const body = Buffer.from(await response.arrayBuffer());
      const headers = Object.fromEntries(
        [...response.headers].filter(([name]) => !OMITTED_HEADERS.has(name.toLowerCase()))
      );
      const finalUrl = response.url === '' ? url : response.url;
      const asset = {body, status: response.status, headers, finalUrl, isRedirected: response.redirected};
      // Negative archive responses are fixtures too, so alias fallback behaves the same offline.
      if (checkIsRecordableTestAsset(url, response.status)) {
        const sha256 = digest(body);
        await mkdir(path, {recursive: true});
        await atomicWrite(join(path, sha256), body);
        await atomicWrite(
          join(path, 'entry.json'),
          JSON.stringify({
            url,
            sha256,
            status: asset.status,
            headers,
            finalUrl,
            isRedirected: asset.isRedirected
          })
        );
      }
      return asset;
    } finally {
      await release();
    }
  }

  const cache: TestAssetCache = {
    read,
    /** @sideEffect Prints whether this consumer needed the network, including failed downloads. */
    report() {
      report(`[test-assets] ${downloads.size} network URLs, ${hits.size} cached URLs`);
      for (const url of downloads) {
        report(`[test-assets] miss ${url}`);
      }
    },
    /** @sideEffect Removes responses unused for thirty days. */
    async prune() {
      const entries = await readdir(root, {withFileTypes: true}).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') {
          return [];
        }
        throw error;
      });
      await Promise.all(
        entries
          .filter(entry => entry.isDirectory() && ENTRY_PATTERN.test(entry.name))
          .map(async entry => {
            const path = join(root, entry.name);
            const release = await lock(path, {realpath: false}).catch((error: NodeJS.ErrnoException) => {
              if (error.code === 'ELOCKED') {
                return undefined;
              }
              throw error;
            });
            if (release === undefined) {
              return;
            }
            try {
              const info = await stat(path).catch(() => undefined);
              if (info !== undefined && Date.now() - info.mtimeMs > MAX_UNUSED_MS) {
                await rm(path, {recursive: true, force: true});
              }
            } finally {
              await release();
            }
          })
      );
    }
  };
  return cache;
}

/** @sideEffect Marks a proxy-backed browser so extra contexts preserve their native HTTP cache. */
export function registerTestAssetProxy(browser: Browser): void {
  proxyBrowsers.add(browser);
}

/** @sideEffect Routes dependency downloads through the machine cache, including requests from workers. */
export async function cacheTestAssets({context}: {readonly context: BrowserContext}): Promise<void> {
  const browser = context.browser();
  if (caches.has(context) || (browser !== null && proxyBrowsers.has(browser))) {
    return;
  }
  const cache = createTestAssetCache();
  caches.set(context, cache);
  await context.route(HTTP_REQUESTS, async route => {
    const method = route.request().method();
    const url = new URL(route.request().url());
    if (!checkIsExternalHttpUrl(url)) {
      await route.fallback();
      return;
    }
    if ((method !== 'GET' && method !== 'HEAD') || !checkIsTestAsset(url)) {
      await route.abort('blockedbyclient');
      throw new Error(`The offline test cache has no fixture for ${method} ${url.href}.`);
    }
    const asset = await cache.read(route.request().url());
    // Routed redirects escape Firefox's cache and WebKit cannot fulfill them. Replay their final body.
    if (asset.finalUrl !== route.request().url() && context.browser()?.browserType().name() === 'chromium') {
      await route.fulfill({status: 307, headers: {...asset.headers, location: asset.finalUrl}});
      return;
    }
    await route.fulfill({
      status: asset.status,
      body: method === 'HEAD' ? undefined : asset.body,
      headers: {...asset.headers, 'content-length': String(asset.body.byteLength)}
    });
  });
}

/** @sideEffect Reports actual external downloads, separate from browser requests satisfied from disk. */
export function reportTestAssets({context}: {readonly context: BrowserContext}): void {
  caches.get(context)?.report();
}

/** @sideEffect Caches Node-side fixture downloads until the returned teardown restores `fetch`. */
export function installTestAssetFetch(): () => void {
  const original = globalThis.fetch;
  const cache = createTestAssetCache({fetchFile: original});
  const cachedFetch = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const {url, method} = readRequestMetadata(input, init);
      if (!checkIsExternalHttpUrl(url)) {
        return original(input, init);
      }
      if ((method !== 'GET' && method !== 'HEAD') || !checkIsTestAsset(url)) {
        throw new Error(`The offline test cache has no fixture for ${method} ${url.href}.`);
      }
      const asset = await cache.read(url.href);
      const body =
        method === 'HEAD' || asset.body.byteLength === 0
          ? undefined
          : (asset.body as Uint8Array<ArrayBuffer>);
      return Object.defineProperties(new Response(body, {status: asset.status, headers: asset.headers}), {
        url: {value: asset.finalUrl},
        redirected: {value: asset.isRedirected}
      });
    },
    original,
    {[FETCH_TRANSPORT]: readFetchTransport(original)}
  );
  globalThis.fetch = cachedFetch;
  return () => {
    if (globalThis.fetch === cachedFetch) {
      globalThis.fetch = original;
    }
    cache.report();
  };
}

/** Public dependency hosts only. Local fixtures and deliberate failure routes remain untouched. */
export function checkIsTestAsset(url: URL): boolean {
  return (
    url.protocol === 'https:' &&
    (url.hostname === 'cdn.jsdelivr.net' ||
      url.hostname === 'data.jsdelivr.com' ||
      url.hostname === 'webr.r-wasm.org' ||
      url.hostname === 'repo.r-wasm.org' ||
      url.hostname === 'pypi.org' ||
      url.hostname === 'files.pythonhosted.org' ||
      url.hostname === 'extensions.duckdb.org' ||
      url.hostname === 'esm.sh' ||
      (url.hostname === 'raw.githubusercontent.com' &&
        url.pathname.startsWith('/rocks-moonscript-org/moonrocks-mirror/')))
  );
}

/** webR's archive store answers 403 for absent aliases. Replay that refusal, never a server outage. */
export function checkIsRecordableTestAsset(url: string, status: number): boolean {
  if ((status >= 200 && status < 300) || status === 404) {
    return true;
  }
  if (status !== 403) {
    return false;
  }
  const parsed = new URL(url);
  return parsed.hostname === 'repo.r-wasm.org' && parsed.pathname.endsWith('.tgz');
}

function checkIsExternalHttpUrl(url: URL): boolean {
  return (
    HTTP_PROTOCOLS.has(url.protocol) &&
    !LOOPBACK_HOSTS.has(url.hostname) &&
    !url.hostname.endsWith('.localhost') &&
    !checkIsFixtureHost(url.hostname)
  );
}

function checkIsFixtureHost(hostname: string): boolean {
  return FIXTURE_DOMAINS.some(domain => hostname === domain || hostname.endsWith(`.${domain}`));
}

function parseCacheMode(value: string): 'fill' | 'strict' {
  const parsed = v.safeParse(cacheModeSchema, value);
  if (!parsed.success) {
    throw new Error('`TYPERION_TEST_ASSETS_MODE` must be `fill` or `strict`.');
  }
  return parsed.output;
}

/** @sideEffect Starts and shares one startup sweep per cache root. */
function pruneOnce(root: string, prune: () => Promise<void>): Promise<void> {
  const active = maintenance.get(root);
  if (active !== undefined) {
    return active;
  }
  const pending = prune();
  maintenance.set(root, pending);
  return pending;
}

function parseCacheDirectory(value: string | undefined, variable: string): string | undefined {
  if (value === undefined || value === '') {
    return undefined;
  }
  const parsed = v.safeParse(cacheRootSchema, value);
  if (!parsed.success) {
    throw new Error(`\`${variable}\` must name an absolute directory outside the repositories.`);
  }
  return parsed.output;
}

function readFetchTransport(fetchFile: typeof fetch): typeof fetch {
  return (fetchFile as typeof fetch & {[FETCH_TRANSPORT]?: typeof fetch})[FETCH_TRANSPORT] ?? fetchFile;
}

function readRequestMetadata(input: Parameters<typeof fetch>[0], init: Parameters<typeof fetch>[1]) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  return {url, method};
}

/** @sideEffect Reads and touches a verified response. Corrupt or incomplete entries refill normally. */
async function readEntry(path: string, url: string): Promise<Asset | undefined> {
  try {
    const parsed = v.safeParse(entrySchema, JSON.parse(await readFile(join(path, 'entry.json'), 'utf8')));
    if (!parsed.success || parsed.output.url !== url) {
      return undefined;
    }
    const entry = parsed.output;
    const body = await readFile(join(path, entry.sha256));
    if (digest(body) !== entry.sha256) {
      return undefined;
    }
    const now = new Date();
    await utimes(path, now, now);
    return {
      body,
      status: entry.status,
      headers: entry.headers,
      finalUrl: entry.finalUrl,
      isRedirected: entry.isRedirected
    };
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

function digest(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** @sideEffect Publishes complete files atomically, with distinct temporary names for concurrent writers. */
async function atomicWrite(path: string, bytes: Buffer | string): Promise<void> {
  const temporary = `${path}.${randomUUID()}.partial`;
  try {
    await writeFile(temporary, bytes);
    await rename(temporary, path);
  } finally {
    await rm(temporary, {force: true});
  }
}
