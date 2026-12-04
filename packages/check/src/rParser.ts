/*
 * R's own parser, from webR in Node, for a notebook's R cells. webR is GPL-3, so it isn't bundled: its
 * Node build downloads from jsDelivr's npm mirror the first time a notebook has R cells, each file is
 * checked against the SHA-256 pinned here on every load, and the files stay in a cache folder for later
 * checks.
 */

import {createHash, randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {basename, dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';

import type {RParserOutcome, RSyntaxError} from '@typerionlabs/compiler/check';

import {removeOldWebR} from '#/cache.ts';

/*
 * Types.
 */

/** What check reads of webR's module. */
type WebRModule = {
  readonly WebR: new (options: {
    readonly baseUrl: string;
    readonly interactive: boolean;
    readonly REnv: Readonly<Record<string, string>>;
  }) => {
    init(): Promise<void>;
    evalRString(code: string, options: {readonly env: Readonly<Record<string, string>>}): Promise<string>;
    close(): void;
  };
};

/*
 * Constants.
 */

const WEBR_VERSION = '0.6.0';

const WEBR_URL = `https://cdn.jsdelivr.net/npm/webr@${WEBR_VERSION}/dist/`;

/** webR's Node build: these files alone parse R, since R's base package is built into `R.wasm`. */
const WEBR_FILES: Readonly<Record<string, string>> = {
  'webr.mjs': '09e640176e49ef4ae084f83fee18979c6700eb32d4dfb2cafb5f189a903ada75',
  'webr-worker.js': 'c64282f5e15b51ef473e26548203313f868208c8988b2c7bdfc22c5730de418b',
  'R.js': '162adb529111d739b37ef1b9f889eb7afbe4fb3288f8a58166cd6d0b04fd7376',
  'R.wasm': '5df459fb222d332e358cf08e4019c0e114398579ed8c62242bfcceeda81222ba',
  'libRblas.so': 'd831496cc1d1e2748519439a0ea509ba966b56db10d13132db52331a270aac74',
  'libRlapack.so': 'df8ca333754f0dd95715df437f6e6d633e4ffbff0176bcb11c15fe3e5dd4e387'
};

/**
 * How long one file may take to arrive, generous enough for `R.wasm`, about 18 MB, on a slow link, so a
 * stalled connection ends the wait rather than hanging the check.
 */
const FILE_DEADLINE_MS = 120_000;

const MS_PER_SECOND = 1000;

/** About what the files above download, for the line that says so. */
const DOWNLOAD_MB = 21;

/**
 * webR's worker is CommonJS, and Node would read it as a module if a folder above the cache declared
 * `"type": "module"`.
 */
const PACKAGE_JSON = '{"type":"commonjs"}\n';

/** No packages attach, since parsing needs none, so R starts in a fraction of a second. */
const R_ENV = {R_HOME: '/usr/lib/R', R_DEFAULT_PACKAGES: 'NULL'};

/** Parses `src` without running it, and answers R's error, or nothing when it parses. */
const PARSE_R = 'tryCatch({ parse(text = src, keep.source = FALSE); "" }, error = conditionMessage)';

/** R's own placing of a parse error: `<text>:<line>:<column>: <message>`. */
const PARSE_ERROR = /^<text>:(\d+):(\d+): ([^\n]*)/;

/*
 * Helpers.
 */

/**
 * R's parser, cached in `cacheDir`, downloading webR there with `fetch` first when it isn't, and
 * saying so through `report`. A cached file that doesn't match its pinned hash throws, naming the file
 * and the folder to delete.
 * @sideEffect Async I/O: downloads to and reads `cacheDir`, and starts R in a worker.
 */
export async function loadRParser({
  cacheDir,
  fetch,
  report,
  deadlineMs = FILE_DEADLINE_MS
}: {
  readonly cacheDir: string;
  readonly fetch: typeof globalThis.fetch;
  readonly report: (line: string) => void;
  readonly deadlineMs?: number;
}): Promise<RParserOutcome> {
  const missing = Object.keys(WEBR_FILES).filter(name => !existsSync(join(cacheDir, name)));
  if (missing.length > 0) {
    report(`Downloading webR ${WEBR_VERSION} to check R's syntax, about ${DOWNLOAD_MB} MB, once.`);
    const failure = await downloadFiles(cacheDir, missing, fetch, deadlineMs);
    if (failure !== undefined) {
      return {kind: 'unchecked', reason: failure};
    }
  }
  await verifyFiles(cacheDir);
  await removeOldWebR(dirname(cacheDir), basename(cacheDir));
  await restorePackageJson(cacheDir);
  const {WebR} = (await import(pathToFileURL(join(cacheDir, 'webr.mjs')).href)) as WebRModule;
  const webR = new WebR({baseUrl: `${cacheDir}/`, interactive: false, REnv: R_ENV});
  await webR.init();
  return {
    kind: 'parser',
    parse: async source => readRSyntaxError(await webR.evalRString(PARSE_R, {env: {src: source}}), source),
    close: () => webR.close()
  };
}

/** The folder under `cacheRoot` that holds this package's pinned webR. */
export function computeWebRCacheDir(cacheRoot: string): string {
  return join(cacheRoot, `webr-${WEBR_VERSION}`);
}

/**
 * R's parse error in `source` as a place and a message, or nothing for the empty answer of a source that
 * parses.
 */
export function readRSyntaxError(answer: string, source: string): RSyntaxError | undefined {
  if (answer === '') {
    return undefined;
  }
  const match = PARSE_ERROR.exec(answer);
  if (match === null) {
    return {line: null, column: null, message: answer};
  }
  const [, line, column, message] = match;
  return {...computeErrorPlace(Number(line), Number(column), source), message};
}

/**
 * R places an error at the end of input in column 0 of the line after the last, so it's placed just
 * past the last line's end instead, where the cell's code stops.
 */
function computeErrorPlace(
  line: number,
  column: number,
  source: string
): {readonly line: number; readonly column: number} {
  if (column > 0) {
    return {line, column};
  }
  const lines = source.split('\n');
  const last = Math.min(line - 1, lines.length);
  if (last < 1) {
    return {line, column: 1};
  }
  return {line: last, column: (lines[last - 1]?.length ?? 0) + 1};
}

/**
 * Downloads each of `names` into `dir`, or says why it couldn't. Each file is written whole, then moved
 * into place, so an interrupted download never leaves a part. Each part's name is its own, so two
 * checks downloading at once never write into one file.
 * @sideEffect Async I/O: writes `dir`.
 */
async function downloadFiles(
  dir: string,
  names: readonly string[],
  fetchFile: typeof fetch,
  deadlineMs: number
): Promise<string | undefined> {
  await mkdir(dir, {recursive: true});
  for (const name of names) {
    const bytes = await fetchWithin(fetchFile, name, deadlineMs);
    if (typeof bytes === 'string') {
      return bytes;
    }
    checkHash(dir, name, bytes);
    const part = join(dir, `${name}.${randomUUID()}.part`);
    await writeFile(part, bytes);
    await rename(part, join(dir, name));
  }
  return undefined;
}

/**
 * One of webR's files, or why it didn't arrive: offline, an error answer, or past `deadlineMs`. The
 * deadline also aborts the request, and holds even for a fetch that ignores the abort.
 * @sideEffect Async I/O: fetches from jsDelivr.
 */
async function fetchWithin(
  fetchFile: typeof fetch,
  name: string,
  deadlineMs: number
): Promise<Buffer | string> {
  const signal = AbortSignal.timeout(deadlineMs);
  const late = new Promise<string>(resolve => {
    signal.addEventListener(
      'abort',
      () => resolve(`jsDelivr didn't send webR's ${name} within ${deadlineMs / MS_PER_SECOND} s`),
      {once: true}
    );
  });
  return Promise.race([requestFile(fetchFile, name, signal), late]);
}

/** @sideEffect Async I/O: fetches from jsDelivr. */
async function requestFile(
  fetchFile: typeof fetch,
  name: string,
  signal: AbortSignal
): Promise<Buffer | string> {
  const response = await fetchFile(`${WEBR_URL}${name}`, {signal}).catch(() => undefined);
  if (response === undefined) {
    return 'offline';
  }
  if (!response.ok) {
    return `jsDelivr answered ${response.status} for webR's ${name}`;
  }
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Checks every cached file against its pinned hash before R starts, so a file changed since it
 * downloaded fails here. R's worker reads the files again as it starts, which only someone who can
 * already write this user's files could race.
 * @sideEffect Async I/O: reads `dir`.
 */
async function verifyFiles(dir: string): Promise<void> {
  for (const name of Object.keys(WEBR_FILES)) {
    checkHash(dir, name, await readFile(join(dir, name)));
  }
}

/**
 * Writes the cache's `package.json` when it is missing or changed, so webR's CommonJS worker loads
 * whatever a folder above declares.
 * @sideEffect Async I/O: may write `dir`.
 */
async function restorePackageJson(dir: string): Promise<void> {
  const path = join(dir, 'package.json');
  const current = await readFile(path, 'utf8').catch(() => undefined);
  if (current !== PACKAGE_JSON) {
    await writeFile(path, PACKAGE_JSON);
  }
}

function checkHash(dir: string, name: string, bytes: Buffer): void {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== WEBR_FILES[name]) {
    throw new Error(
      `webR's ${name} doesn't match the hash check pins (${sha256}). Delete ${dir} and run again.`
    );
  }
}
