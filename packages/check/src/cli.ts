#!/usr/bin/env node
/*
 * `npx @typerionlabs/check <notebook>.typerion.md [--json]`: checks one notebook file on this machine and
 * prints its problems. It runs no cell and sends nothing to Typerion. It does fetch the types of the npm
 * packages the notebook imports from esm.sh, as the editor does.
 *
 * Exit codes: 0 when the notebook has no errors, 1 when it has some, 2 when the file can't be read or
 * checked, or the arguments are wrong.
 */

import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';

import {loadCompileTools} from '@typerionlabs/compiler/node';

import {checkNotebook, formatProblems} from '#/checkNotebook.ts';
import type {ImportResolver} from '#/checkNotebook.ts';

/*
 * Constants.
 */

const USAGE = 'Usage: npx @typerionlabs/check <notebook>.typerion.md [--json]';

const JSON_FLAG = '--json';

const HELP_FLAG = '--help';

const EXIT_CLEAN = 0;
const EXIT_PROBLEMS = 1;
const EXIT_UNCHECKED = 2;

/**
 * Core carries no library and reads no other notebook, so each `typerion:` node import is unchecked
 * rather than fetched.
 */
const resolveNoNodes: ImportResolver = () => Promise.resolve({kind: 'unchecked'});

/*
 * Script.
 */

const args = process.argv.slice(2);
if (args.includes(HELP_FLAG)) {
  console.log(USAGE);
  process.exit(EXIT_CLEAN);
}
const files = args.filter(arg => arg !== JSON_FLAG);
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

const checked = await loadCompileTools()
  .then(tools => checkNotebook(tools, source, resolveNoNodes))
  .catch((error: unknown) => {
    console.error(`Couldn't check ${file}: ${describeError(error)}`);
    process.exit(EXIT_UNCHECKED);
  });
for (const notice of checked.notices) {
  console.error(notice);
}
const {problems} = checked;
console.log(isJson ? JSON.stringify(problems, undefined, 2) : formatProblems(basename(file), problems));
// An exit code rather than `process.exit`, which could cut off output still flushing to a pipe.
process.exitCode = problems.some(problem => problem.severity === 'error') ? EXIT_PROBLEMS : EXIT_CLEAN;

/*
 * Helpers.
 */

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
