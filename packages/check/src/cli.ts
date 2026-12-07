#!/usr/bin/env node
/*
 * Checks one notebook file on this machine and prints its problems. It runs no cell and sends nothing
 * to Typerion. It fetches the types of the notebook's npm imports from esm.sh and its Python and Lua
 * packages, as the editor does, and webR's Node build once to parse R cells. All of it is cached.
 *
 * Exit codes: 0 when the notebook has no errors, 1 when it has some, 2 when the file can't be read or
 * checked, or the arguments are wrong.
 */

import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {basename, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

import type * as DuckDB from '@duckdb/duckdb-wasm/blocking';
import {checkNotebook, formatProblems} from '@typerionlabs/compiler/check';
import type {ImportResolver, Problem} from '@typerionlabs/compiler/check';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import type {Notebook} from '@typerionlabs/format';
import {splitTextCell} from '@typerionlabs/format/cells';
import {isQueryCell, isTextCell} from '@typerionlabs/format/languages';
import {createLibraryResolver} from '@typerionlabs/library';

import {computeCacheRoot, prepareCacheRoot} from '#/cache.ts';
import {createDeclarationFetch, createPackageFileFetch, createPinnedFileStore} from '#/diskCache.ts';
import {computeWebRCacheDir, loadRParser} from '#/rParser.ts';
import {checkSqlExtensions} from '#/sqlExtensions.ts';

/*
 * Constants.
 */

const USAGE =
  'Usage: npx --yes @typerionlabs/check@latest <notebook>.typerion.md [--json] [--cache-dir <path>]\n' +
  '       npx --yes @typerionlabs/check@latest --version\n' +
  '       npx --yes @typerionlabs/check@latest --help\n' +
  '--cache-dir <path>  Cache folder (relative to the working directory).';

const JSON_FLAG = '--json';

const HELP_FLAG = '--help';
const VERSION_FLAG = '--version';
const CACHE_DIR_FLAG = '--cache-dir';

const EXIT_CLEAN = 0;
const EXIT_PROBLEMS = 1;
const EXIT_UNCHECKED = 2;

const resolveLibrary = createLibraryResolver();

/**
 * A diagram is checked by its own library in a browser, which this check doesn't load, so one that won't
 * draw passes here while the editor refuses it.
 */
const DIAGRAMS_NOTICE = 'Not checked: diagrams.';

/*
 * Script.
 */

const args = process.argv.slice(2);
if (args.includes(HELP_FLAG)) {
  console.log(USAGE);
  process.exit(EXIT_CLEAN);
}
if (args.includes(VERSION_FLAG)) {
  const {version} = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as {
    readonly version: string;
  };
  console.log(version);
  process.exit(EXIT_CLEAN);
}
const cacheIndex = args.indexOf(CACHE_DIR_FLAG);
const cacheOverride = cacheIndex < 0 ? undefined : args[cacheIndex + 1];
if (
  cacheIndex >= 0 &&
  (cacheOverride === undefined ||
    cacheOverride.startsWith('-') ||
    args.lastIndexOf(CACHE_DIR_FLAG) !== cacheIndex)
) {
  console.error(USAGE);
  process.exit(EXIT_UNCHECKED);
}
const files = args.filter(
  (arg, index) => arg !== JSON_FLAG && index !== cacheIndex && (cacheIndex < 0 || index !== cacheIndex + 1)
);
const isJson = args.includes(JSON_FLAG);
const [file] = files;
if (file === undefined || files.length > 1 || files.some(arg => arg.startsWith('-'))) {
  console.error(USAGE);
  process.exit(EXIT_UNCHECKED);
}

const source = await readFile(file, 'utf8').catch((error: unknown) => {
  console.error(`Couldn't read ${file}: ${describeError(error)}`);
  process.exit(EXIT_UNCHECKED);
});

const cacheRoot =
  cacheOverride === undefined ? computeCacheRoot(process.platform, homedir()) : resolve(cacheOverride);
const {cachedFetch, pinnedFiles} = await prepareCacheRoot(cacheRoot)
  .then(async () => ({
    cachedFetch: await createDeclarationFetch(cacheRoot, await createPackageFileFetch(cacheRoot, fetch)),
    pinnedFiles: await createPinnedFileStore(cacheRoot)
  }))
  .catch((error: unknown) => {
    console.error(`Couldn't use cache folder ${cacheRoot}: ${describeError(error)}`);
    process.exit(EXIT_UNCHECKED);
  });

const checked = await loadCompileTools({pythonPackageTypes: 'scientific', fetch: cachedFetch, pinnedFiles})
  .then(tools => checkNotebook(tools, source, resolveImports, loadCachedRParser, checkSqlCells))
  .catch(async (error: unknown) => {
    const reason = describeError(error);
    console.error(`Couldn't check ${file}: ${reason}`);
    if (isJson) {
      const problem: Problem = {
        cell: null,
        line: null,
        column: null,
        severity: 'error',
        message: reason,
        language: null,
        code: 'check-failed'
      };
      await new Promise<void>(resolve => {
        process.stdout.write(`${JSON.stringify([problem], undefined, 2)}\n`, () => resolve());
      });
    }
    process.exit(EXIT_UNCHECKED);
  });
for (const notice of checked.notices) {
  console.error(notice);
}
if (checkHasDiagram(checked.built?.notebook)) {
  console.error(DIAGRAMS_NOTICE);
}
const {problems} = checked;
console.log(isJson ? JSON.stringify(problems, undefined, 2) : formatProblems(basename(file), problems));
// An exit code rather than `process.exit`, which could cut off output still flushing to a pipe.
process.exitCode = problems.some(problem => problem.severity === 'error') ? EXIT_PROBLEMS : EXIT_CLEAN;

/*
 * Helpers.
 */

/** The CLI checks bundled constants while leaving host-owned notebook imports to their host. */
async function resolveImports(specifier: string): ReturnType<ImportResolver> {
  const resolution = await resolveLibrary(specifier);
  return resolution.kind === 'missing' ? {kind: 'unchecked'} : resolution;
}

/** @sideEffect Async I/O: may download webR into this user's cache, and starts R. */
function loadCachedRParser(): ReturnType<typeof loadRParser> {
  return loadRParser({
    cacheDir: computeWebRCacheDir(cacheRoot),
    fetch,
    report: line => console.error(line)
  });
}

/** @sideEffect Checks extension availability with the bundled SQL engine, without executing cells. */
async function checkSqlCells(notebook: Notebook): Promise<readonly Problem[]> {
  if (!notebook.cells.some(isQueryCell)) {
    return [];
  }
  const require = createRequire(import.meta.url);
  const mainModule = fileURLToPath(new URL('./vendor/sql/duckdb-eh.wasm', import.meta.url));
  await verifySqlEngine(mainModule);
  return checkSqlExtensions(notebook, mainModule, (): typeof DuckDB =>
    require(fileURLToPath(new URL('./vendor/sql/duckdb-node-blocking.cjs', import.meta.url)))
  );
}

/** @sideEffect Verifies the packaged engine before Emscripten can abort outside its loading promise. */
async function verifySqlEngine(mainModule: string): Promise<void> {
  const expected = await readFile(`${mainModule}.sha256`, 'utf8');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(mainModule)) {
    hash.update(chunk);
  }
  if (hash.digest('hex') !== expected.trim()) {
    throw new Error("DuckDB's engine doesn't match its pinned SHA-256.");
  }
}

/** Whether a text cell of `notebook` holds a Mermaid or Graphviz diagram. */
function checkHasDiagram(notebook: Notebook | undefined): boolean {
  return (
    notebook?.cells.some(
      cell => isTextCell(cell) && splitTextCell(cell.source).some(segment => 'diagram' in segment)
    ) === true
  );
}

function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  if ('syscall' in error && typeof error.syscall === 'string') {
    return error.message.split(`, ${error.syscall} `, 1)[0]!;
  }
  return error.message;
}
