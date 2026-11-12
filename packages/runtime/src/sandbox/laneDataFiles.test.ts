import {describe, expect, test} from 'vite-plus/test';

import {createLaneDataFiles} from '#/sandbox/laneDataFiles.ts';
import type {LaneDataFileSystem} from '#/sandbox/laneDataFiles.ts';

/*
 * Types.
 */

type FakeFileSystem = {
  readonly fs: LaneDataFileSystem;
  readonly files: ReadonlyMap<string, string>;
  readonly protectedPaths: ReadonlySet<string>;
  readonly shutFolders: ReadonlySet<string>;
};

/*
 * Constants.
 */

const STARS_SHA = 'a'.repeat(64);

const PLANETS_SHA = 'b'.repeat(64);

const NEW_STARS_SHA = 'c'.repeat(64);

const RUN_ID = 1;

/** The mode a folder no one may add to, remove from or rename in has. */
const SHUT_FOLDER_MODE = 0o555;

/*
 * Tests.
 */

describe('createLaneDataFiles', () => {
  test('writes each sent file read-only in a nested folder, replaces a changed one, and removes one the lock drops', async () => {
    const {fs, files, protectedPaths} = createFakeFileSystem();
    const replies: unknown[] = [];
    const dataFiles = createLaneDataFiles(fs, describeTestFailure, reply => replies.push(reply));

    await dataFiles.sync(RUN_ID, {
      folder: '/notebook',
      listed: {'data/raw/stars.csv': STARS_SHA, 'data/planets.csv': PLANETS_SHA},
      named: [encodeFile('data/raw/stars.csv', 'Vega'), encodeFile('data/planets.csv', 'Mars')]
    });
    const first = {files: new Map(files), protectedPaths: new Set(protectedPaths)};
    const replaced = await dataFiles.sync(RUN_ID, {
      folder: '/notebook',
      listed: {'data/raw/stars.csv': NEW_STARS_SHA},
      named: [encodeFile('data/raw/stars.csv', 'Deneb')]
    });

    expect(first).toEqual({
      files: new Map([
        ['/notebook/data/raw/stars.csv', 'Vega'],
        ['/notebook/data/planets.csv', 'Mars']
      ]),
      protectedPaths: new Set(['/notebook/data/raw/stars.csv', '/notebook/data/planets.csv'])
    });
    expect(replaced).toBeUndefined();
    expect(files).toEqual(new Map([['/notebook/data/raw/stars.csv', 'Deneb']]));
    expect(protectedPaths).toEqual(new Set(['/notebook/data/raw/stars.csv']));
    expect(replies).toEqual([
      {type: 'synced', id: RUN_ID},
      {type: 'synced', id: RUN_ID}
    ]);
  });

  test('leaves data/ and each folder in it shut after a sync, also one that sends nothing', async () => {
    const {fs, shutFolders} = createFakeFileSystem();
    const dataFiles = createLaneDataFiles(fs, describeTestFailure, ignoreReply);

    await dataFiles.sync(RUN_ID, {
      folder: '/notebook',
      listed: {'data/raw/deep/stars.csv': STARS_SHA},
      named: [encodeFile('data/raw/deep/stars.csv', 'Vega')]
    });
    const afterWrite = new Set(shutFolders);
    await dataFiles.sync(RUN_ID, {folder: '/notebooks/typerion/milo/stars', listed: {}, named: []});

    expect(afterWrite).toEqual(new Set(['/notebook/data', '/notebook/data/raw', '/notebook/data/raw/deep']));
    expect(shutFolders).toEqual(new Set([...afterWrite, '/notebooks/typerion/milo/stars/data']));
  });

  test("keeps a file the lock still pins when a run sends nothing, and leaves another folder's files alone", async () => {
    const {fs, files} = createFakeFileSystem();
    const dataFiles = createLaneDataFiles(fs, describeTestFailure, ignoreReply);
    const listed = {'data/stars.csv': STARS_SHA};

    await dataFiles.sync(RUN_ID, {
      folder: '/notebook',
      listed,
      named: [encodeFile('data/stars.csv', 'Vega')]
    });
    await dataFiles.sync(RUN_ID, {folder: '/notebooks/typerion/milo/stars', listed: {}, named: []});
    await dataFiles.sync(RUN_ID, {folder: '/notebook', listed, named: []});

    expect(files).toEqual(new Map([['/notebook/data/stars.csv', 'Vega']]));
  });

  test('answers a write that fails partway with the reply that ends the Worker, and still shuts data/', async () => {
    const {fs, shutFolders} = createFakeFileSystem('/notebook/data/planets.csv');
    const replies: unknown[] = [];
    const dataFiles = createLaneDataFiles(fs, describeTestFailure, reply => replies.push(reply));

    const ended = await dataFiles.sync(RUN_ID, {
      folder: '/notebook',
      listed: {'data/stars.csv': STARS_SHA, 'data/planets.csv': PLANETS_SHA},
      named: [encodeFile('data/stars.csv', 'Vega'), encodeFile('data/planets.csv', 'Mars')]
    });

    expect(ended).toEqual({type: 'fatal', error: 'Ended: /notebook/data/planets.csv is full.'});
    expect(shutFolders).toEqual(new Set(['/notebook/data']));
    expect(replies).toEqual([]);
  });
});

/*
 * Helpers.
 */

function ignoreReply(): void {}

function describeTestFailure(error: unknown): string {
  return `Ended: ${error instanceof Error ? error.message : String(error)}`;
}

function encodeFile(path: string, text: string) {
  return {path, bytes: new TextEncoder().encode(text)};
}

/**
 * A file system that refuses a write over a protected file, and any change inside a shut folder, as
 * Pyodide's and webR's do.
 * @param refused A path whose write fails, as a full disk's would.
 */
function createFakeFileSystem(refused?: string): FakeFileSystem {
  const folders = new Set<string>();
  const shutFolders = new Set<string>();
  const files = new Map<string, string>();
  const protectedPaths = new Set<string>();
  const checkChangeable = (path: string): void => {
    const parent = path.slice(0, path.lastIndexOf('/'));
    if (!folders.has(parent) || shutFolders.has(parent)) {
      throw new Error(`${parent} can't change.`);
    }
  };
  const fs: LaneDataFileSystem = {
    makeFolder: path => {
      const parts = path.split('/');
      for (const [index] of parts.entries()) {
        const folder = parts.slice(0, index + 1).join('/');
        if (folder === '' || folders.has(folder)) {
          continue;
        }
        if (shutFolders.has(folder.slice(0, folder.lastIndexOf('/')))) {
          throw new Error(`${folder} can't be made.`);
        }
        folders.add(folder);
      }
    },
    setFolderMode: (paths, mode) => {
      for (const path of paths.filter(folder => folders.has(folder))) {
        if (mode === SHUT_FOLDER_MODE) {
          shutFolders.add(path);
        } else {
          shutFolders.delete(path);
        }
      }
    },
    open: path => {
      checkChangeable(path);
      if (protectedPaths.has(path)) {
        throw new Error(`${path} is read-only.`);
      }
      if (path === refused) {
        throw new Error(`${path} is full.`);
      }
      files.set(path, '');
      return {
        write: bytes => {
          files.set(path, (files.get(path) ?? '') + new TextDecoder().decode(bytes));
        },
        close: () => undefined
      };
    },
    remove: paths => {
      for (const path of paths) {
        checkChangeable(path);
        files.delete(path);
        protectedPaths.delete(path);
      }
    },
    protect: paths => {
      for (const path of paths) {
        protectedPaths.add(path);
      }
    }
  };
  return {fs, files, protectedPaths, shutFolders};
}
