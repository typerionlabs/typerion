#!/usr/bin/env node
/*
 * Runs Typerion on this machine: the app on `127.0.0.1`, each notebook's sandbox on its own name under
 * `localhost` at the next port, and Python's and R's runtime files after that, kept in this person's
 * cache folder. Notebooks stay in the browser. Nothing is sent to a Typerion service.
 *
 * Exit codes: 0 once stopped, 1 when it can't start, 2 when the arguments are wrong.
 */

import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';

import {close, startBuiltApp} from '@typerionlabs/local/built-app';
import type {BuiltAppDirs} from '@typerionlabs/local/built-app';

import {parseOptions, USAGE} from '#/options.ts';
import {computeCacheRoot, createRuntimeFileCache} from '#/runtimeFileCache.ts';

/*
 * Constants.
 */

const EXIT_STOPPED = 0;
const EXIT_UNSTARTED = 1;
const EXIT_USAGE = 2;

/** Where `build` puts the app and the runtime's pages, beside this file. */
const DIRS: BuiltAppDirs = {
  client: fileURLToPath(new URL('./app/client/', import.meta.url)),
  serverEntry: fileURLToPath(new URL('./app/server/server.js', import.meta.url)),
  sandbox: fileURLToPath(new URL('./sandbox/', import.meta.url)),
  runtimeFiles: fileURLToPath(new URL('./runtime-files/', import.meta.url))
};

/*
 * Script.
 */

const options = parseOptions(process.argv.slice(2));
if (options.kind === 'help') {
  console.log(USAGE);
  process.exit(EXIT_STOPPED);
}
if (options.kind === 'version') {
  const {version} = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as {
    readonly version: string;
  };
  console.log(version);
  process.exit(EXIT_STOPPED);
}
if (options.kind === 'invalid') {
  console.error(`${options.reason}\n${USAGE}`);
  process.exit(EXIT_USAGE);
}

const started = await createRuntimeFileCache(computeCacheRoot(process.platform, homedir()))
  .then(store => startBuiltApp(options.port, DIRS, store))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(EXIT_UNSTARTED);
  });
const origin = started.url.slice(0, -1);
console.log(`Typerion answers at ${origin}.`);
if (options.browser === 'open') {
  openBrowser(started.url);
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void Promise.all(started.servers.map(close)).then(() => process.exit(EXIT_STOPPED));
  });
}

/*
 * Helpers.
 */

/**
 * Opens `url` in the default browser. One that can't open leaves the printed address to follow.
 * @sideEffect Starts the platform's opener.
 */
function openBrowser(url: string): void {
  const [command, ...args] = computeOpener(process.platform, url);
  const opener = spawn(command, args, {stdio: 'ignore', detached: true});
  opener.on('error', () => undefined);
  opener.unref();
}

function computeOpener(platform: string, url: string): readonly [string, ...string[]] {
  if (platform === 'darwin') {
    return ['open', url];
  }
  if (platform === 'win32') {
    return ['cmd', '/c', 'start', '""', url];
  }
  return ['xdg-open', url];
}
