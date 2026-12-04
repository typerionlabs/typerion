import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterEach, describe, expect, it} from 'vite-plus/test';

import {computeCacheRoot} from '#/cache.ts';
import {computeWebRCacheDir, loadRParser, readRSyntaxError} from '#/rParser.ts';

/*
 * Constants.
 */

/** It downloads webR the first time, about 21 MB, so it runs only with `TYPERION_CHECK_WEBR=1`. */
const IS_WEBR_RUN = process.env.TYPERION_CHECK_WEBR === '1';

const LOAD_MS = 120_000;

const WEBR_FILE_NAMES = ['webr.mjs', 'webr-worker.js', 'R.js', 'R.wasm', 'libRblas.so', 'libRlapack.so'];

/** A machine offline: every request fails before it reaches a server. */
const fetchOffline: typeof fetch = () => Promise.reject(new TypeError('fetch failed'));

const fetchNotFound: typeof fetch = () => Promise.resolve(new Response(undefined, {status: 404}));

/** A connection that stalls: it never answers, and ignores the abort. */
const fetchStalled: typeof fetch = () => new Promise<Response>(() => {});

/** Short, so the stalled download ends quickly. */
const SHORT_DEADLINE_MS = 50;

/*
 * Tests.
 */

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, {recursive: true, force: true});
  }
});

describe('readRSyntaxError', () => {
  it("places R's error where R puts it, and an end of input just past the cell's last line", () => {
    expect(readRSyntaxError('', 'x <- 1')).toBeUndefined();
    expect(
      readRSyntaxError("<text>:3:1: unexpected '}'\n2:   a +\n3: }\n   ^", 'f <- function(a) {\n  a +\n}')
    ).toEqual({
      line: 3,
      column: 1,
      message: "unexpected '}'"
    });
    expect(
      readRSyntaxError('<text>:2:0: unexpected end of input\n1: x <- c(1, 2\n   ^', 'x <- c(1, 2')
    ).toEqual({
      line: 1,
      column: 12,
      message: 'unexpected end of input'
    });
  });

  it("keeps an answer R didn't place as the whole message, with no place", () => {
    expect(readRSyntaxError('invalid multibyte string', 'x')).toEqual({
      line: null,
      column: null,
      message: 'invalid multibyte string'
    });
  });
});

describe('loadRParser', () => {
  it('says once that it downloads, and leaves R unchecked when the download fails', async () => {
    const reports: string[] = [];
    const report = (line: string) => reports.push(line);

    expect(await loadRParser({cacheDir: createDirectory(), fetch: fetchOffline, report})).toEqual({
      kind: 'unchecked',
      reason: 'offline'
    });
    expect(await loadRParser({cacheDir: createDirectory(), fetch: fetchNotFound, report})).toEqual({
      kind: 'unchecked',
      reason: "jsDelivr answered 404 for webR's webr.mjs"
    });
    expect(reports).toEqual([
      "Downloading webR 0.6.0 to check R's syntax, about 21 MB, once.",
      "Downloading webR 0.6.0 to check R's syntax, about 21 MB, once."
    ]);
  });

  it('gives up on a file that never arrives by its deadline, and leaves R unchecked', async () => {
    expect(
      await loadRParser({
        cacheDir: createDirectory(),
        fetch: fetchStalled,
        report: () => {},
        deadlineMs: SHORT_DEADLINE_MS
      })
    ).toEqual({kind: 'unchecked', reason: "jsDelivr didn't send webR's webr.mjs within 0.05 s"});
  });

  it('refuses a cached file that no longer matches its pin, naming it and the folder to delete', async () => {
    const cacheDir = createDirectory();
    for (const name of WEBR_FILE_NAMES) {
      writeFileSync(join(cacheDir, name), 'changed');
    }

    await expect(loadRParser({cacheDir, fetch: fetchOffline, report: () => {}})).rejects.toThrow(
      `webR's webr.mjs doesn't match the hash check pins (`
    );
    await expect(loadRParser({cacheDir, fetch: fetchOffline, report: () => {}})).rejects.toThrow(
      `Delete ${cacheDir} and run again.`
    );
  });

  it.runIf(IS_WEBR_RUN)(
    "parses R with R's own parser in Node, and places what won't parse",
    async () => {
      const parser = await loadRParser({
        cacheDir: computeWebRCacheDir(computeCacheRoot(process.platform, homedir())),
        fetch,
        report: () => {}
      });
      if (parser.kind !== 'parser') {
        throw new Error(`R's parser didn't load: ${JSON.stringify(parser)}`);
      }
      try {
        expect(await parser.parse('x <- c(1, 2)\nz <- cell.fit::model')).toBeUndefined();
        expect(await parser.parse('x <- c(1, 2')).toEqual({
          line: 1,
          column: 12,
          message: 'unexpected end of input'
        });
        expect(await parser.parse('f <- function(a) {\n  a +\n}')).toEqual({
          line: 3,
          column: 1,
          message: "unexpected '}'"
        });
      } finally {
        parser.close();
      }
    },
    LOAD_MS
  );
});

/*
 * Helpers.
 */

/** @sideEffect Creates a temporary folder, removed after each test. */
function createDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'typerion-webr-'));
  directories.push(directory);
  return directory;
}
