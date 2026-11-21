#!/usr/bin/env node
/*
 * `npx @typerionlabs/run <notebook>.typerion.md [--json] [--timeout=<seconds>]`: runs every cell of one
 * notebook file in headless Chromium on this machine, and reports how each ended, with its error, logs,
 * values and what it shows. It checks the file first, as `@typerionlabs/check` does, and runs nothing
 * when that finds an error. Typerion's sandbox pages are served on loopback, and Python, R, SQL and npm
 * packages load from their public CDNs. Nothing is sent to Typerion.
 *
 * Exit codes: 0 when every cell finished, 1 when the notebook has an error or a cell didn't finish, 2
 * when the file can't be read, the arguments are wrong, or no browser could start.
 */

import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';

import {loadCompileTools} from '@typerionlabs/compiler/node';
import {createLibraryResolver} from '@typerionlabs/library';

import {computeExitCode, EXIT_CLEAN, EXIT_UNRUN, runNotebook} from '#/runNotebook.ts';
import {formatRunReport} from '#/runReport.ts';

/*
 * Constants.
 */

const USAGE = 'Usage: npx @typerionlabs/run <notebook>.typerion.md [--json] [--timeout=<seconds>]';

const JSON_FLAG = '--json';
const HELP_FLAG = '--help';
const TIMEOUT_FLAG = '--timeout=';

/** Long enough for a first run's Python or R to download and install, which later runs keep cached. */
const DEFAULT_TIMEOUT_S = 300;
const MS_PER_SECOND = 1000;

/** A day, well past any run, and inside what a timer can wait. */
const MAX_TIMEOUT_S = 86_400;

/** Seconds as a person writes them, such as `90` or `1.5`, not `0x10` or `1e3`. */
const DECIMAL_SECONDS = /^\d+(\.\d+)?$/;

/** What the build stages beside this bundle: the host page and the runtime's sandbox pages. */
const HOST_DIR = fileURLToPath(new URL('./host/', import.meta.url));
const SANDBOX_DIR = fileURLToPath(new URL('./sandbox/', import.meta.url));

/** The browser profile every run shares, so Pyodide, webR and npm packages stay cached. */
const PROFILE_DIR = join(homedir(), '.cache', 'typerion-run', 'profile');

/*
 * Script.
 */

const args = readArgs(process.argv.slice(2));
if (args.kind === 'help') {
  console.log(USAGE);
  process.exit(EXIT_CLEAN);
}
if (args.kind === 'wrong') {
  console.error(USAGE);
  process.exit(EXIT_UNRUN);
}
const {file, isJson, timeoutS} = args;

const source = await readFile(file, 'utf8').catch((error: unknown) => {
  console.error(`Couldn't read ${file}: ${describeError(error)}`);
  process.exit(EXIT_UNRUN);
});

const {report, notices} = await loadCompileTools()
  .then(tools =>
    runNotebook(source, {
      notebook: basename(file),
      tools,
      // A run reads only the library's notebooks, so any other import is missing.
      resolve: createLibraryResolver(),
      hostDir: HOST_DIR,
      sandboxDir: SANDBOX_DIR,
      profileDir: PROFILE_DIR,
      timeoutMs: timeoutS * MS_PER_SECOND
    })
  )
  .catch((error: unknown) => {
    console.error(`Couldn't run ${file}: ${describeError(error)}`);
    process.exit(EXIT_UNRUN);
  });
for (const notice of notices) {
  console.error(notice);
}
console.log(isJson ? JSON.stringify(report, undefined, 2) : formatRunReport(report));
// An exit code rather than `process.exit`, which could cut off output still flushing to a pipe.
process.exitCode = computeExitCode(report);

/*
 * Helpers.
 */

/** What the arguments ask for: the usage, a run, or `wrong` for arguments that ask for neither. */
function readArgs(
  given: readonly string[]
):
  | {readonly kind: 'help'}
  | {readonly kind: 'wrong'}
  | {readonly kind: 'run'; readonly file: string; readonly isJson: boolean; readonly timeoutS: number} {
  if (given.includes(HELP_FLAG)) {
    return {kind: 'help'};
  }
  const files = given.filter(arg => !arg.startsWith('-'));
  const flags = given.filter(arg => arg.startsWith('-'));
  const parseIsKnown = (flag: string): boolean => flag === JSON_FLAG || flag.startsWith(TIMEOUT_FLAG);
  const timeoutS = readTimeout(flags);
  const [file] = files;
  if (file === undefined || files.length > 1 || !flags.every(parseIsKnown) || timeoutS === undefined) {
    return {kind: 'wrong'};
  }
  return {kind: 'run', file, isJson: flags.includes(JSON_FLAG), timeoutS};
}

/**
 * The `--timeout=<seconds>` given once, the default without one, or `undefined` for a repeated flag, or
 * one that isn't a plain number of seconds within `MAX_TIMEOUT_S`.
 */
function readTimeout(flags: readonly string[]): number | undefined {
  const given = flags.filter(arg => arg.startsWith(TIMEOUT_FLAG)).map(arg => arg.slice(TIMEOUT_FLAG.length));
  if (given.length === 0) {
    return DEFAULT_TIMEOUT_S;
  }
  const [text] = given;
  if (given.length > 1 || text === undefined || !DECIMAL_SECONDS.test(text)) {
    return undefined;
  }
  const seconds = Number(text);
  return seconds > 0 && seconds <= MAX_TIMEOUT_S ? seconds : undefined;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
