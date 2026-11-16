import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {BUILTIN_DATA_FILES} from '#/sandbox/builtinData.ts';
import {createDataFiles, describeUnopenedFile, readPackageCall} from '#/sandbox/dataFiles.ts';
import type {DataFiles} from '#/sandbox/dataFiles.ts';
import {STALL_MS} from '#/sandbox/moduleLoad.ts';
import {RUNTIME_CHANNEL} from '#/schemas/messages.ts';
import type {HostMessage, ReadDataFileMessage} from '#/schemas/messages.ts';
import COUNTRIES from '#/vendor/data/countries-110m.json?raw';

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
  test('loads pinned built-in countries for cell fetch and native lanes without asking the host', async () => {
    const page = vi.fn<typeof fetch>(() => Promise.resolve(new Response(COUNTRIES)));
    const asked = vi.fn();
    const files = createDataFiles(asked, page);
    const scope = files.setRun(0, {});
    const bytes = await scope.fetch('/data/countries-110m.json').then(response => response.text());
    const named = await scope.readNamed("sf::st_read('/data/countries-110m.json')", 'notebook');
    expect(bytes).toBe(COUNTRIES);
    expect(named.listed).toEqual({
      'data/countries-110m.json': BUILTIN_DATA_FILES['data/countries-110m.json']
    });
    expect(new TextDecoder().decode(named.named[0]?.bytes)).toBe(COUNTRIES);
    expect(asked).not.toHaveBeenCalled();
    expect(page).toHaveBeenCalledTimes(1);
    const guarded = {fetch: page};
    files.guardFetch(guarded);
    expect(await guarded.fetch('/data/countries-110m.json').then(response => response.text())).toBe(
      COUNTRIES
    );
    await expect(guarded.fetch('/data/private.json')).rejects.toThrow('no file');
  });

  test('an imported native scope reads built-ins without root overrides or private files', async () => {
    const page = vi.fn<typeof fetch>(() => Promise.resolve(new Response(COUNTRIES)));
    const asked = vi.fn();
    const files = createDataFiles(asked, page);
    const scope = files.setRun(0, {'data/countries-110m.json': STARS_SHA, ...FILES});
    const named = await scope.readNamed(
      "open('/data/countries-110m.json'); open('data/stars.csv')",
      'builtin'
    );
    expect(named.listed).toEqual({
      'data/countries-110m.json': BUILTIN_DATA_FILES['data/countries-110m.json']
    });
    expect(named.named.map(file => [file.path, new TextDecoder().decode(file.bytes)])).toEqual([
      ['data/countries-110m.json', COUNTRIES]
    ]);
    expect(asked).not.toHaveBeenCalled();
  });

  test('a locked country file takes precedence over the built-in, including the package guard', async () => {
    const page = vi.fn<typeof fetch>();
    const {files, asked, lock} = createAnswering(page);
    lock.current = {'data/countries-110m.json': STARS_SHA};
    const scope = files.setRun(0, lock.current);
    expect(await scope.fetch('/data/countries-110m.json').then(response => response.text())).toBe(STARS_TEXT);
    expect(asked.map(request => request.path)).toEqual(['data/countries-110m.json']);
    const guarded = {fetch: page};
    files.guardFetch(guarded);
    await expect(guarded.fetch('/data/countries-110m.json')).rejects.toThrow("can't read");
    expect(page).not.toHaveBeenCalled();
  });

  test('refuses built-in bytes that do not match the map pin', async () => {
    const files = createDataFiles(
      () => undefined,
      () => Promise.resolve(new Response('{}'))
    );
    await expect(files.setRun(0, {}).read('/data/countries-110m.json')).rejects.toThrow('pinned SHA-256');
  });

  test('says each failure in its own sentence', async () => {
    const answers: Readonly<Record<string, Answer>> = {
      moved: {outcome: 'moved'},
      refused: {outcome: 'refused', message: 'This browser holds no notebook files yet.'},
      published: {outcome: 'refused', message: "A published page can't read a notebook's files yet."},
      mismatch: {outcome: 'mismatch'},
      wrongHash: {outcome: 'file', sha256: PLANETS_SHA, bytes: new ArrayBuffer(1)},
      unlisted: {outcome: 'unlisted'},
      tooLarge: {outcome: 'too-large'}
    };
    const failures = await Promise.all(
      Object.entries(answers).map(async ([name, answer]) => [name, await readFailure(answer)] as const)
    );
    const {files} = createAnswering();
    const scope = files.setRun(0, FILES);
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
    await expect(scope.read('data/moons.csv')).rejects.toThrow(
      new Error('This notebook has no file `data/moons.csv`.')
    );
    await expect(scope.read('data/Stars.csv')).rejects.toThrow(
      new Error(
        "This cell reads `data/Stars.csv`, but the notebook's file is `data/stars.csv`. Write the path as `data/stars.csv`."
      )
    );
    await expect(guarded.fetch('data/stars.csv')).rejects.toThrow(
      new Error(
        "A package can't read `data/stars.csv` itself. Read it with `await fetch('data/stars.csv')` and pass the text to the package."
      )
    );
    expect(describeUnopenedFile('./data/stars.csv', scope.listPaths())).toBe(
      "This cell builds the path `data/stars.csv` as it runs, and Typerion loads only the files a cell names. Write `'data/stars.csv'` in the cell as text."
    );
    vi.useFakeTimers();
    const late = createDataFiles(() => undefined, fetch);
    const lateScope = late.setRun(0, FILES);
    const waiting = lateScope.read('data/stars.csv');
    vi.advanceTimersByTime(STALL_MS);
    await expect(waiting).rejects.toThrow(new Error("`data/stars.csv` didn't arrive. Run the cell again."));
  });

  test('asks once for a file many reads and runs share, and again for a new pin', async () => {
    const {files, asked, lock} = createAnswering();
    const first = files.setRun(0, FILES);

    const reads = await Promise.all([first.read('data/stars.csv'), first.read('./data/stars.csv')]);
    const second = files.setRun(1, FILES);
    await second.read('data/stars.csv');
    lock.current = {...FILES, 'data/stars.csv': 'c'.repeat(64)};
    const third = files.setRun(2, lock.current);
    await third.read('data/stars.csv');

    expect(reads.map(bytes => new TextDecoder().decode(bytes))).toEqual([STARS_TEXT, STARS_TEXT]);
    expect(asked.map(request => [request.runId, request.path])).toEqual([
      [0, 'data/stars.csv'],
      [2, 'data/stars.csv']
    ]);
  });

  test('keeps each scope on its original listing and run when the manifest changes', async () => {
    const asked: Asked[] = [];
    const files = createDataFiles(request => asked.push(request), fetch);
    const old = files.setRun(0, {'data/stars.csv': STARS_SHA});
    const guarded = {fetch: vi.fn<typeof fetch>()};
    files.guardFetch(guarded);
    const latest = files.setRun(7, {'data/stars.csv': PLANETS_SHA, 'data/moons.csv': STARS_SHA});

    await expect(old.read('data/moons.csv')).rejects.toThrow('This notebook has no file `data/moons.csv`.');
    await expect(guarded.fetch('data/moons.csv')).rejects.toThrow(
      "A package can't read `data/moons.csv` itself"
    );
    expect(old.listPaths()).toEqual(['data/stars.csv']);
    const oldNamed = old.readNamed("open('data/stars.csv'); open('data/moons.csv')", 'notebook');
    const newRead = latest.read('data/stars.csv');
    expect(asked.map(request => [request.runId, request.path])).toEqual([
      [0, 'data/stars.csv'],
      [7, 'data/stars.csv']
    ]);
    for (const request of asked) {
      const isOld = request.runId === 0;
      files.answer({
        channel: RUNTIME_CHANNEL,
        type: 'data-file',
        requestId: request.requestId,
        path: request.path,
        answer: {
          outcome: 'file',
          sha256: isOld ? STARS_SHA : PLANETS_SHA,
          bytes: new TextEncoder().encode(isOld ? 'old' : 'new').buffer
        }
      });
    }
    const named = await oldNamed;
    expect(named.listed).toEqual({'data/stars.csv': STARS_SHA});
    expect(named.named.map(file => [file.path, new TextDecoder().decode(file.bytes)])).toEqual([
      ['data/stars.csv', 'old']
    ]);
    expect(new TextDecoder().decode(await newRead)).toBe('new');
  });

  test('asks again after a file did not arrive', async () => {
    vi.useFakeTimers();
    const asked: Asked[] = [];
    const files = createDataFiles(request => asked.push(request), fetch);
    const scope = files.setRun(0, FILES);

    const first = scope.read('data/stars.csv');
    vi.advanceTimersByTime(STALL_MS - 1);
    expect(asked).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await expect(first).rejects.toThrow("didn't arrive");
    void scope.read('data/stars.csv').catch(() => undefined);

    expect(asked).toHaveLength(2);
  });

  test('loads each listed literal before the cell runs, and fails a literal that differs only in case', () => {
    const {files, asked} = createAnswering();
    const scope = files.setRun(0, FILES);

    const named = scope.warm(
      "fetch('data/stars.csv'); fetch(\"./data/stars.csv\"); fetch(`data/moons.csv`); fetch('data/../x');"
    );
    const miscased = scope.warm("fetch('data/Planets.csv');");

    expect(named).toBeUndefined();
    expect(asked.map(request => request.path)).toEqual(['data/stars.csv']);
    expect(miscased).toBe(
      "This cell reads `data/Planets.csv`, but the notebook's file is `data/planets.csv`. Write the path as `data/planets.csv`."
    );
  });

  test('reads each listed file a source names once, by any spelling, and fails a literal in another case', async () => {
    const {files, asked} = createAnswering();
    const scope = files.setRun(0, FILES);

    const read = await scope.readNamed(
      "a = open('./data/stars.csv')\nb = open(\"data/stars.csv\")\nc = open('/data/stars.csv')\nd = open('data/moons.csv')\ne = read.csv('/data/planets.csv')\n",
      'notebook'
    );

    expect(read.listed).toEqual(FILES);
    expect(read.named.map(file => [file.path, new TextDecoder().decode(file.bytes)])).toEqual([
      ['data/stars.csv', STARS_TEXT],
      ['data/planets.csv', STARS_TEXT]
    ]);
    expect(asked.map(request => request.path)).toEqual(['data/stars.csv', 'data/planets.csv']);
    await expect(scope.readNamed("read.csv('data/Planets.csv')", 'notebook')).rejects.toThrow(
      new Error(
        "This cell reads `data/Planets.csv`, but the notebook's file is `data/planets.csv`. Write the path as `data/planets.csv`."
      )
    );
    await expect(scope.readNamed("read.csv('/data/Planets.csv')", 'notebook')).rejects.toThrow(
      new Error(
        "This cell reads `/data/Planets.csv`, but the notebook's file is `data/planets.csv`. Write the path as `data/planets.csv`."
      )
    );
  });

  test("a cell's fetch reads the same bytes by either spelling, and passes every other request on", async () => {
    const page = vi.fn<typeof fetch>(() => Promise.resolve(new Response('page')));
    const {files} = createAnswering(page);
    const scope = files.setRun(0, FILES);

    const texts = await Promise.all(
      [
        'data/stars.csv',
        './data/stars.csv',
        '/data/stars.csv',
        new URL('/data/stars.csv', document.baseURI),
        new Request('/data/stars.csv'),
        'notes.txt',
        'https://example.test/data/stars.csv'
      ].map(async url => (await scope.fetch(url)).text())
    );

    expect(texts).toEqual([STARS_TEXT, STARS_TEXT, STARS_TEXT, STARS_TEXT, STARS_TEXT, 'page', 'page']);
    expect(page.mock.calls.map(([url]) => url)).toEqual(['notes.txt', 'https://example.test/data/stars.csv']);
  });

  test("a cell's fetch reads a URL or Request for a listed file, and hands every other request on untouched", async () => {
    const page = vi.fn<typeof fetch>(() => Promise.resolve(new Response('page')));
    const {files} = createAnswering(page);
    const scope = files.setRun(0, FILES);
    const folder = new URL('./', document.baseURI);
    const requestInit: RequestInit = {headers: {accept: 'text/csv'}};
    const passed: (string | URL | Request)[] = [
      new URL('data/stars.csv?v=1', folder),
      new URL('data/stars.csv#top', folder),
      new URL('notes.txt', folder),
      new URL('data/stars.csv', 'https://other.test/'),
      new Request('https://other.test/data/stars.csv'),
      new Request(new URL('data/../notes.txt', folder))
    ];

    const reads = await Promise.all(
      [
        new URL('data/stars.csv', folder),
        new URL('./data/stars.csv', folder).href,
        new Request(new URL('data/stars.csv', folder)),
        new Request('data/stars.csv')
      ].map(async input => (await scope.fetch(input, requestInit)).text())
    );
    for (const input of passed) {
      await scope.fetch(input, requestInit);
    }

    expect(reads).toEqual([STARS_TEXT, STARS_TEXT, STARS_TEXT, STARS_TEXT]);
    expect(page.mock.calls).toHaveLength(passed.length);
    for (const [index, [input, init]] of page.mock.calls.entries()) {
      expect(input).toBe(passed[index]);
      expect(init).toBe(requestInit);
    }
  });

  test("a cell's fetch reads a listed file with GET, by default or by name", async () => {
    const {files} = createAnswering();
    const scope = files.setRun(0, FILES);

    const texts = await Promise.all([
      scope.fetch('data/stars.csv', {method: 'get'}).then(response => response.text()),
      scope.fetch(new Request('data/stars.csv')).then(response => response.text())
    ]);

    expect(texts).toEqual([STARS_TEXT, STARS_TEXT]);
  });

  test("a cell's fetch answers HEAD for a listed file with its headers and an empty body", async () => {
    const {files} = createAnswering();
    const scope = files.setRun(0, FILES);

    const response = await scope.fetch('data/stars.csv', {method: 'HEAD'});

    expect([response.status, await response.text()]).toEqual([200, '']);
  });

  test("a cell's fetch refuses any other method for a listed file, by init or by Request", async () => {
    const {files, asked} = createAnswering();
    const scope = files.setRun(0, FILES);

    const sentence = new Error('`data/stars.csv` can only be read, not sent to.');

    await expect(scope.fetch('./data/stars.csv', {method: 'POST', body: 'x'})).rejects.toThrow(sentence);
    await expect(scope.fetch(new Request('data/stars.csv', {method: 'DELETE'}))).rejects.toThrow(sentence);
    expect(asked).toEqual([]);
  });

  test("a cell's fetch passes a method on any other URL through untouched", async () => {
    const page = vi.fn<typeof fetch>(() => Promise.resolve(new Response('page')));
    const {files} = createAnswering(page);
    const scope = files.setRun(0, FILES);
    const input = new URL('notes.txt', document.baseURI);
    const init: RequestInit = {method: 'POST', body: 'x'};

    await scope.fetch(input, init);

    expect(page.mock.calls[0]?.[0]).toBe(input);
    expect(page.mock.calls[0]?.[1]).toBe(init);
  });

  test("a cell's fetch refuses a URL or Request that differs from a listed file only in case", async () => {
    const {files} = createAnswering();
    const scope = files.setRun(0, FILES);
    const folder = new URL('./', document.baseURI);
    const sentence =
      "This cell reads `data/Stars.csv`, but the notebook's file is `data/stars.csv`. Write the path as `data/stars.csv`.";

    await expect(scope.fetch(new URL('data/Stars.csv', folder))).rejects.toThrow(new Error(sentence));
    await expect(scope.fetch(new Request('data/Stars.csv'))).rejects.toThrow(new Error(sentence));
  });

  test("the page's fetch refuses a URL or Request for a listed file and passes the rest on", async () => {
    const page = vi.fn<typeof fetch>(() => Promise.resolve(new Response('page')));
    const guarded = {fetch: page};
    const {files} = createAnswering();
    files.setRun(0, FILES);
    files.guardFetch(guarded);
    const folder = new URL('./', document.baseURI);
    const sentence =
      "A package can't read `data/stars.csv` itself. Read it with `await fetch('data/stars.csv')` and pass the text to the package.";
    const other = new URL('data/stars.csv', 'https://other.test/');
    const notes = new Request('notes.txt');

    await expect(guarded.fetch(new URL('data/stars.csv', folder))).rejects.toThrow(new Error(sentence));
    await expect(guarded.fetch(new Request('data/stars.csv'))).rejects.toThrow(new Error(sentence));
    await expect(guarded.fetch(new URL('./data/stars.csv', folder).href)).rejects.toThrow(
      new Error(sentence)
    );
    await expect(guarded.fetch(new Request('data/Stars.csv'))).rejects.toThrow(
      "This cell reads `data/Stars.csv`, but the notebook's file is `data/stars.csv`."
    );
    await guarded.fetch(other);
    await guarded.fetch(notes);

    expect(page.mock.calls.map(([input]) => input)).toEqual([other, notes]);
  });

  test('a notebook with no files answers a data path it lacks in its own words, and passes the rest on', async () => {
    const page = vi.fn<typeof fetch>(() => Promise.resolve(new Response('page')));
    const guarded = {fetch: page};
    const {files} = createAnswering();
    files.setRun(0, {});
    files.guardFetch(guarded);
    const folder = new URL('./', document.baseURI);
    const sentence = 'This notebook has no file `data/moons.csv`.';
    const notes = new URL('notes.txt', folder);

    await expect(guarded.fetch('./data/moons.csv')).rejects.toThrow(new Error(sentence));
    await expect(guarded.fetch(new URL('data/moons.csv', folder))).rejects.toThrow(new Error(sentence));
    await expect(guarded.fetch(new Request('data/moons.csv'))).rejects.toThrow(new Error(sentence));
    await guarded.fetch(notes);
    await guarded.fetch('https://other.test/data/moons.csv');

    expect(page.mock.calls.map(([input]) => input)).toEqual([notes, 'https://other.test/data/moons.csv']);
  });

  test("the page's fetch refuses a relative path inside data/, and passes any other on", async () => {
    const page = vi.fn<typeof fetch>(() => Promise.resolve(new Response('page')));
    const guarded = {fetch: page};
    const {files} = createAnswering();
    files.setRun(0, FILES);
    files.guardFetch(guarded);

    await expect(guarded.fetch('./data/stars.csv')).rejects.toThrow("can't read `data/stars.csv` itself");
    await expect(guarded.fetch('data/moons.csv')).rejects.toThrow(
      new Error('This notebook has no file `data/moons.csv`.')
    );
    expect(await (await guarded.fetch('notes.txt')).text()).toBe('page');
  });
});

describe('describeUnopenedFile', () => {
  test('names a listed path the cell built, one in another case, or one the notebook lacks, and leaves any other path to the language', () => {
    const listed = Object.keys(FILES);

    expect(
      [
        'data/stars.csv',
        './data/Stars.csv',
        'data/moons.csv',
        '/data/stars.csv',
        '/data/Stars.csv',
        '/data/moons.csv',
        '/notebook/data/stars.csv',
        '/database/stars.csv',
        '/data/../stars.csv',
        '../data/stars.csv',
        'https://example.test/data/stars.csv',
        'notes.txt'
      ].map(written => describeUnopenedFile(written, listed))
    ).toEqual([
      "This cell builds the path `data/stars.csv` as it runs, and Typerion loads only the files a cell names. Write `'data/stars.csv'` in the cell as text.",
      "This cell reads `./data/Stars.csv`, but the notebook's file is `data/stars.csv`. Write the path as `data/stars.csv`.",
      'This notebook has no file `data/moons.csv`.',
      "This cell builds the path `data/stars.csv` as it runs, and Typerion loads only the files a cell names. Write `'data/stars.csv'` in the cell as text.",
      "This cell reads `/data/Stars.csv`, but the notebook's file is `data/stars.csv`. Write the path as `data/stars.csv`.",
      'This notebook has no file `data/moons.csv`.',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    ]);
    expect(describeUnopenedFile('data/moons.csv', [])).toBe('This notebook has no file `data/moons.csv`.');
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
  const scope = files.setRun(0, FILES);
  try {
    await scope.read('data/stars.csv');
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('The read succeeded.');
}
