import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {PUBLISHED_PAGE_READS_NO_FILES} from '#/dataFileSentences.ts';
import {createDataFiles, readPackageCall} from '#/sandbox/dataFiles.ts';
import type {DataFiles} from '#/sandbox/dataFiles.ts';
import {STALL_MS} from '#/sandbox/moduleLoad.ts';
import {RUNTIME_CHANNEL} from '#/schemas/messages.ts';
import type {HostMessage, ReadDataFileMessage} from '#/schemas/messages.ts';

/*
 * Types.
 */

type Answer = Extract<HostMessage, {readonly type: 'data-file'}>['answer'];

type Asked = Omit<ReadDataFileMessage, 'channel' | 'type'>;

/*
 * Constants.
 */

const STARS_SHA = 'a'.repeat(64);

const PLANETS_SHA = 'b'.repeat(64);

const FILES = {'data/stars.csv': STARS_SHA, 'data/planets.csv': PLANETS_SHA};

const STARS_TEXT = 'name\nVega\n';

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
});

describe('createDataFiles', () => {
  test('says each failure in its own sentence', async () => {
    const answers: Readonly<Record<string, Answer>> = {
      moved: {outcome: 'moved'},
      refused: {outcome: 'refused', message: 'This browser holds no notebook files yet.'},
      published: {outcome: 'refused', message: PUBLISHED_PAGE_READS_NO_FILES},
      mismatch: {outcome: 'mismatch'},
      wrongHash: {outcome: 'file', sha256: PLANETS_SHA, bytes: new ArrayBuffer(1)},
      unlisted: {outcome: 'unlisted'},
      tooLarge: {outcome: 'too-large'}
    };
    const failures = await Promise.all(
      Object.entries(answers).map(async ([name, answer]) => [name, await readFailure(answer)] as const)
    );
    const {files} = createAnswering();
    files.setRun(0, FILES);
    const guarded = {fetch: vi.fn<typeof fetch>()};
    files.guardFetch(guarded);

    expect(Object.fromEntries(failures)).toEqual({
      moved: 'The notebook changed since this page opened it. Reload the page to read `data/stars.csv`.',
      refused: "`data/stars.csv` couldn't be read. This browser holds no notebook files yet.",
      published: "`data/stars.csv` couldn't be read. A published page can't read a notebook's files yet.",
      mismatch: "`data/stars.csv` doesn't match the SHA-256 the lock pins for it, so no cell reads it.",
      wrongHash: "`data/stars.csv` doesn't match the SHA-256 the lock pins for it, so no cell reads it.",
      unlisted: 'This notebook has no file `data/stars.csv`.',
      tooLarge:
        "`data/stars.csv` is larger than 64 MB, the most a notebook's file can be here. Use a smaller file, or split it."
    });
    await expect(files.read('data/moons.csv')).rejects.toThrow(
      new Error('This notebook has no file `data/moons.csv`.')
    );
    await expect(files.read('data/Stars.csv')).rejects.toThrow(
      new Error(
        "This cell reads `data/Stars.csv`, but the notebook's file is `data/stars.csv`. Write the path as `data/stars.csv`."
      )
    );
    await expect(guarded.fetch('data/stars.csv')).rejects.toThrow(
      new Error(
        "A package can't read `data/stars.csv` itself. Read it with `await fetch('data/stars.csv')` and pass the text to the package."
      )
    );
    vi.useFakeTimers();
    const late = createDataFiles(() => undefined, fetch);
    late.setRun(0, FILES);
    const waiting = late.read('data/stars.csv');
    vi.advanceTimersByTime(STALL_MS);
    await expect(waiting).rejects.toThrow(new Error("`data/stars.csv` didn't arrive. Run the cell again."));
  });

  test('asks once for a file many reads and runs share, and again for a new pin', async () => {
    const {files, asked, lock} = createAnswering();
    files.setRun(0, FILES);

    const reads = await Promise.all([files.read('data/stars.csv'), files.read('./data/stars.csv')]);
    files.setRun(1, FILES);
    await files.read('data/stars.csv');
    lock.current = {...FILES, 'data/stars.csv': 'c'.repeat(64)};
    files.setRun(2, lock.current);
    await files.read('data/stars.csv');

    expect(reads.map(bytes => new TextDecoder().decode(bytes))).toEqual([STARS_TEXT, STARS_TEXT]);
    expect(asked.map(request => [request.runId, request.path])).toEqual([
      [0, 'data/stars.csv'],
      [2, 'data/stars.csv']
    ]);
  });

  test('asks again after a file did not arrive', async () => {
    vi.useFakeTimers();
    const asked: Asked[] = [];
    const files = createDataFiles(request => asked.push(request), fetch);
    files.setRun(0, FILES);

    const first = files.read('data/stars.csv');
    vi.advanceTimersByTime(STALL_MS - 1);
    expect(asked).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await expect(first).rejects.toThrow("didn't arrive");
    void files.read('data/stars.csv').catch(() => undefined);

    expect(asked).toHaveLength(2);
  });

  test('loads each listed literal before the cell runs, and fails a literal that differs only in case', () => {
    const {files, asked} = createAnswering();
    files.setRun(0, FILES);

    const named = files.warm(
      "fetch('data/stars.csv'); fetch(\"./data/stars.csv\"); fetch(`data/moons.csv`); fetch('data/../x');"
    );
    const miscased = files.warm("fetch('data/Planets.csv');");

    expect(named).toBeUndefined();
    expect(asked.map(request => request.path)).toEqual(['data/stars.csv']);
    expect(miscased).toBe(
      "This cell reads `data/Planets.csv`, but the notebook's file is `data/planets.csv`. Write the path as `data/planets.csv`."
    );
  });

  test("a cell's fetch reads the same bytes by either spelling, and passes every other request on", async () => {
    const page = vi.fn<typeof fetch>(() => Promise.resolve(new Response('page')));
    const {files} = createAnswering(page);
    files.setRun(0, FILES);

    const texts = await Promise.all(
      ['data/stars.csv', './data/stars.csv', 'notes.txt', 'https://example.test/data/stars.csv'].map(
        async url => (await files.fetch(url)).text()
      )
    );

    expect(texts).toEqual([STARS_TEXT, STARS_TEXT, 'page', 'page']);
    expect(page.mock.calls.map(([url]) => url)).toEqual(['notes.txt', 'https://example.test/data/stars.csv']);
  });

  test("the page's fetch refuses only a relative path the lock lists", async () => {
    const page = vi.fn<typeof fetch>(() => Promise.resolve(new Response('page')));
    const guarded = {fetch: page};
    const {files} = createAnswering();
    files.setRun(0, FILES);
    files.guardFetch(guarded);

    await expect(guarded.fetch('./data/stars.csv')).rejects.toThrow("can't read `data/stars.csv` itself");
    expect(await (await guarded.fetch('data/moons.csv')).text()).toBe('page');
  });
});

describe('readPackageCall', () => {
  test("names the package function that a cell called, in Chromium's and WebKit's stacks", () => {
    const chromium = [
      'Error',
      '    at text (https://esm.sh/d3-fetch@3.0.1/es2022/d3-fetch.mjs:2:10)',
      '    at csv (https://esm.sh/d3-fetch@3.0.1/es2022/d3-fetch.mjs:3:20)',
      '    at cell:stars:4:9'
    ].join('\n');
    const webKit = [
      'csv@https://esm.sh/d3-fetch@3.0.1/es2022/d3-fetch.mjs:3:20',
      'module code@cell:stars:4:9'
    ].join('\n');
    const fromCell = ['Error', '    at cell:stars:4:9'].join('\n');

    expect([readPackageCall(chromium), readPackageCall(webKit), readPackageCall(fromCell)]).toEqual([
      'csv',
      'csv',
      undefined
    ]);
  });
});

/*
 * Helpers.
 */

/**
 * Data files whose host answers every request with the file's text, under the pin its run sent. A
 * test that changes a pin sets `lock.current` as it calls `setRun`.
 */
function createAnswering(pageFetch: typeof fetch = fetch): {
  readonly files: DataFiles;
  readonly asked: Asked[];
  readonly lock: {current: Readonly<Record<string, string>>};
} {
  const asked: Asked[] = [];
  const lock: {current: Readonly<Record<string, string>>} = {current: FILES};
  const files: DataFiles = createDataFiles(request => {
    asked.push(request);
    const sha256 = lock.current[request.path] ?? '';
    queueMicrotask(() =>
      files.answer({
        channel: RUNTIME_CHANNEL,
        type: 'data-file',
        requestId: request.requestId,
        path: request.path,
        answer: {outcome: 'file', sha256, bytes: new TextEncoder().encode(STARS_TEXT).buffer}
      })
    );
  }, pageFetch);
  return {files, asked, lock};
}

/** The sentence a read of `data/stars.csv` fails with when the host gives `answer`. */
async function readFailure(answer: Answer): Promise<string> {
  const files: DataFiles = createDataFiles(request => {
    queueMicrotask(() =>
      files.answer({
        channel: RUNTIME_CHANNEL,
        type: 'data-file',
        requestId: request.requestId,
        path: request.path,
        answer
      })
    );
  }, fetch);
  files.setRun(0, FILES);
  try {
    await files.read('data/stars.csv');
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('The read succeeded.');
}
