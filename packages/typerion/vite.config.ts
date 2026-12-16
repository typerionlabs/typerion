import {createHash} from 'node:crypto';
import {cpSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

import {defineConfig} from 'vite-plus';
import type {Plugin} from 'vite-plus';

/*
 * Constants.
 */

const DIST_DIR = fileURLToPath(new URL('./dist/', import.meta.url));

/** The checkout this build runs in, whose absolute path is the build machine's and never ships. */
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** TanStack Start's route manifest, which names each route's source file by its absolute path. */
const START_MANIFEST = /^_tanstack-start-manifest.*\.js$/;

/** Files the package ships as text, which could carry a path. */
const TEXT_FILE = /\.(?:js|mjs|html|css|json|txt|md)$/;

const CLIENT_ASSETS = join(DIST_DIR, 'app', 'client', 'assets');

const SERVER_ASSETS = join(DIST_DIR, 'app', 'server', 'assets');

/**
 * A chunk the build names for the content hash of the library file it carries, such as a recorded
 * figure, which both the client and the server bundle.
 */
const RECORDED_CHUNK = /^[a-f0-9]{64}-[\w-]+\.js$/;

/** Where the runtime's `build` writes its pages. Its own module that names them can't load in a config. */
const RUNTIME_PAGES = {
  sandbox: fileURLToPath(new URL('../runtime/dist/sandbox/', import.meta.url)),
  'runtime-files': fileURLToPath(new URL('../runtime/dist/runtime-files/', import.meta.url))
};

/*
 * Config.
 */

/**
 * The command as one file beside the app's build, which `build` writes first into `dist/app`. The
 * published package has no runtime dependencies.
 */
export default defineConfig({
  build: {
    ssr: 'src/cli.ts',
    outDir: 'dist',
    // The app's build sits in the same folder.
    emptyOutDir: false,
    target: 'node22',
    rollupOptions: {output: {entryFileNames: 'cli.js', codeSplitting: false}}
  },
  ssr: {noExternal: true},
  plugins: [copyRuntimePages(), shareRecordedText(), dropCheckoutPath()],
  test: {include: ['src/**/*.test.ts'], environment: 'node'}
});

/*
 * Helpers.
 */

/** @sideEffect Copies the runtime's built sandbox and runtime files pages into `dist`. */
function copyRuntimePages(): Plugin {
  return {
    name: 'copy-runtime-pages',
    apply: 'build',
    writeBundle() {
      for (const [target, source] of Object.entries(RUNTIME_PAGES)) {
        const destination = `${DIST_DIR}${target}`;
        rmSync(destination, {recursive: true, force: true});
        cpSync(source, destination, {recursive: true});
      }
    }
  };
}

/**
 * The client and the server each bundle the library's recorded files as modules of one text. In the
 * package both sit on one disk, so each server module whose text a client module also holds re-exports
 * the client's instead. The texts are compared whole, so a pair that differs keeps both.
 * @sideEffect Rewrites those server modules in `dist/app/server/assets`.
 */
function shareRecordedText(): Plugin {
  return {
    name: 'share-recorded-text',
    apply: 'build',
    async writeBundle() {
      const clientByText = new Map<string, string>();
      for (const name of listRecordedChunks(CLIENT_ASSETS)) {
        const path = join(CLIENT_ASSETS, name);
        clientByText.set(hashText(await importText(path)), path);
      }
      for (const name of listRecordedChunks(SERVER_ASSETS)) {
        const path = join(SERVER_ASSETS, name);
        const clientPath = clientByText.get(hashText(await importText(path)));
        if (clientPath !== undefined) {
          writeFileSync(path, `export {default} from './${relative(SERVER_ASSETS, clientPath)}';\n`);
        }
      }
    }
  };
}

/**
 * Rewrites the start manifest's source paths relative to the checkout, since the server never reads
 * them, then fails the build if any other shipped text file still holds the checkout's path.
 * @sideEffect Rewrites the manifest in `dist/app/server/assets`.
 * @throws When another file holds the checkout's path.
 */
function dropCheckoutPath(): Plugin {
  return {
    name: 'drop-checkout-path',
    apply: 'build',
    enforce: 'post',
    writeBundle() {
      for (const name of readdirSync(SERVER_ASSETS).filter(file => START_MANIFEST.test(file))) {
        const path = join(SERVER_ASSETS, name);
        writeFileSync(path, readFileSync(path, 'utf8').replaceAll(REPO_ROOT, ''));
      }
      const leaking = listFiles(DIST_DIR).filter(
        path => TEXT_FILE.test(path) && readFileSync(path, 'utf8').includes(REPO_ROOT)
      );
      if (leaking.length > 0) {
        throw new Error(`These built files hold the checkout's path ${REPO_ROOT}: ${leaking.join(', ')}.`);
      }
    }
  };
}

function listFiles(directory: string): readonly string[] {
  return readdirSync(directory, {recursive: true, withFileTypes: true})
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name));
}

function listRecordedChunks(directory: string): readonly string[] {
  return readdirSync(directory).filter(name => RECORDED_CHUNK.test(name));
}

/**
 * @sideEffect Imports the module.
 * @throws When its default export isn't text, since then it isn't a recorded file.
 */
async function importText(path: string): Promise<string> {
  const {default: text} = (await import(pathToFileURL(path).href)) as {readonly default: unknown};
  if (typeof text !== 'string') {
    throw new Error(`${path} doesn't carry a recorded file's text.`);
  }
  return text;
}

function hashText(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
