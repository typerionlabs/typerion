import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {build} from 'vite';
import {describe, expect, test} from 'vite-plus/test';

import {NEWER_PAGE, UNREADABLE_PAGE} from '#/readerPage.ts';
import {FIXTURE_TEXT, prepareFixtureSource, readFixtureNotebook} from '#/schemas/readerBuild.fixture.ts';
import {READER_BUILD_VERSION, readReaderBuild, writeReaderBuild} from '#/schemas/readerBuild.ts';
import type {NotebookReaderSource} from '#/types/reader.ts';

/*
 * Types.
 */

type StoredJson = {
  version: number;
  notebook: string;
  program: {cells: {name: string; language?: string}[]};
  text: {templates: Record<string, unknown>};
  sources: Record<string, unknown>;
  problems: Record<string, unknown>;
};

/**
 * Whether `T` is plain JSON by type: no `Map`, `Set`, `Date` or `null`, and no required key that may be
 * `undefined`. A union answers `true` only when every member does.
 */
type IsPlainJson<T> = [CheckPlainJson<T>] extends [true] ? true : false;

type CheckPlainJson<T> = T extends ReadonlyMap<unknown, unknown> | ReadonlySet<unknown> | Date
  ? false
  : T extends readonly (infer Item)[]
    ? CheckPlainJson<Item>
    : T extends object
      ? {[Key in keyof T]-?: CheckPlainKey<T, Key>}[keyof T]
      : T extends undefined | null
        ? false
        : true;

type CheckPlainKey<T, Key extends keyof T> = undefined extends T[Key]
  ? Partial<Pick<T, Key>> extends Pick<T, Key>
    ? CheckPlainJson<Exclude<T[Key], undefined>>
    : false
  : CheckPlainJson<T[Key]>;

/*
 * Constants.
 */

const ENTRY = fileURLToPath(new URL('./readerBuild.ts', import.meta.url));

/** The build every version 4 reader must keep reading, as it was first written. */
const PINNED_V4 = new URL('./readerBuild.v4.fixture.json', import.meta.url);

const STARS = new URL('../../../library/src/notebooks/stars.typerion.md', import.meta.url);

/** The fixture with its Python cell named for a member every object inherits. */
const CONSTRUCTOR_TEXT = FIXTURE_TEXT.replace('{#hot}', '{#constructor}');

/** The fixture with prose whose slots are an attribute holding a value and a diagram. */
const ATTRIBUTE_TEXT = FIXTURE_TEXT.replace(
  /<!-- cell intro -->\n[\s\S]*?\n\n```ts/,
  '<!-- cell intro -->\n[peak ${peak}](https://example.test/${peak})\n\n```dot\ndigraph { a -> b }\n```\n\n```ts'
);

/** Packages a host's worker may bundle behind this subpath: valibot, format's reader, runtime's schemas. */
const ALLOWED_PACKAGES =
  /\/node_modules\/(?:valibot|yaml|smol-toml|markdown-it|mdurl|uc\.micro|linkify-it|entities|punycode\.js|es-module-lexer|@lezer\/[a-z]+)\//;

/** The server reader also prepares heading anchors from stored prose, without DOM or rendering code. */
const ALLOWED_SOURCES =
  /\/packages\/(?:format\/src|runtime\/src\/(?:schemas|lib|frameShortcuts\.ts|theme\.ts)|python\/src|editor\/src\/(?:schemas|readerPage\.ts|headingIds\.ts|headingPreparation\.ts))\b/;

/*
 * Tests.
 */

describe('@typerionlabs/editor/schemas', () => {
  test('bundles nothing that draws, touches the DOM or edits, only valibot, format and runtime schemas', async () => {
    const output = await build({
      configFile: false,
      logLevel: 'silent',
      build: {ssr: ENTRY, write: false, rollupOptions: {output: {entryFileNames: 'readerBuild.mjs'}}},
      ssr: {noExternal: true}
    });
    const modules = listModuleIds(output);

    expect(modules.length).toBeGreaterThan(0);
    expect(modules.filter(id => !ALLOWED_PACKAGES.test(id) && !ALLOWED_SOURCES.test(id))).toEqual([]);
    expect(modules.filter(id => id.endsWith('.tsx') || /react|codemirror|packages\/ui\//.test(id))).toEqual(
      []
    );
  }, 60_000);
});

describe('NotebookReaderSource', () => {
  test('holds only plain JSON by type', () => {
    const isPlainJson: IsPlainJson<NotebookReaderSource> = true;

    expect(isPlainJson).toBe(true);
  });

  test.each([
    ['the fixture', FIXTURE_TEXT],
    ['stars', readFileSync(STARS, 'utf8')]
  ])('is %s exactly, written as JSON and parsed again', async (_name, text) => {
    const source = await prepareFixtureSource(readFixtureNotebook(text));

    expect(JSON.parse(JSON.stringify(source))).toStrictEqual(source);
  });
});

describe('readReaderBuild', () => {
  test.each([
    ['the fixture', FIXTURE_TEXT],
    ['stars', readFileSync(STARS, 'utf8')],
    ['a notebook with a cell named `constructor`', CONSTRUCTOR_TEXT]
  ])('reads %s back exactly as it was written, through JSON', async (_name, text) => {
    const source = await prepareFixtureSource(readFixtureNotebook(text));

    const reading = readReaderBuild(throughJson(writeReaderBuild(source, text)), text);

    expect(reading).toEqual({kind: 'read', source});
  });

  test('keeps a cell named `constructor`, and finds no such cell where there is none', async () => {
    const named = readStored(await writeFixture(CONSTRUCTOR_TEXT), CONSTRUCTOR_TEXT);
    const unnamed = readStored(await writeFixture(), FIXTURE_TEXT);

    expect(Object.hasOwn(named.sources, 'constructor')).toBe(true);
    expect(named.program.cells.map(cell => cell.name)).toContain('constructor');
    for (const record of [
      unnamed.text.templates,
      unnamed.text.notebook.marks.citations,
      unnamed.sources,
      unnamed.problems
    ]) {
      expect(record['constructor']).toBeUndefined();
    }
  });

  test('keeps reading the version 4 build as it was first written', async () => {
    const written = throughJson(writeReaderBuild(await prepareFixtureSource(), FIXTURE_TEXT));
    const pinned: unknown = JSON.parse(readFileSync(PINNED_V4, 'utf8'));

    expect(written).toEqual(pinned);
    expect(readReaderBuild(pinned, FIXTURE_TEXT).kind).toBe('read');
  });

  test('upgrades existing prepared prose headings on the server without changing the stored version', async () => {
    const text = FIXTURE_TEXT.replace('<!-- cell intro -->', '<!-- cell intro -->\n## Results\n');
    const stored = await writeFixture(text);
    const templates = stored.text.templates as Record<string, {html: string}>;
    templates['intro']!.html = templates['intro']!.html.replace(
      / id="[^"]*" data-heading="\d+" tabindex="-1"/gu,
      ''
    );
    const source = readStored(stored, text);
    expect(source.text.templates['intro']?.html).toContain(
      '<h2 id="results" data-heading="0" tabindex="-1">Results</h2>'
    );
  });

  test("reads a build a newer Typerion wrote as newer, in a reader's words", async () => {
    const stored = await writeFixture();

    expect(readReaderBuild({...stored, version: READER_BUILD_VERSION + 1}, FIXTURE_TEXT)).toEqual({
      kind: 'newer',
      message: NEWER_PAGE
    });
  });

  test.each<[string, (stored: StoredJson) => unknown, string?]>([
    ['has no version', ({version: _version, ...rest}) => rest],
    ['is an older version, which a host projects itself', stored => ({...stored, version: 3})],
    ['has a version that is no integer', stored => ({...stored, version: 4.5})],
    ['holds a key no version 4 build has', stored => ({...stored, extra: true})],
    ['is of other text than the reviewed copy', stored => stored, `${FIXTURE_TEXT} `],
    [
      'holds text that does not read',
      stored => ({...stored, notebook: 'no front matter'}),
      'no front matter'
    ],
    [
      'names a program cell its notebook lacks',
      stored => withProgram(stored, cells => [...cells, {name: 'ghost', javascript: 'export {};'}])
    ],
    [
      'runs a cell in another language than its notebook gives it',
      stored =>
        withProgram(stored, cells =>
          cells.map(cell => (cell.name === 'hot' ? {name: 'hot', javascript: 'export {};'} : cell))
        )
    ],
    [
      'leaves a Python cell without a program cell',
      stored => withProgram(stored, cells => cells.filter(cell => cell.name !== 'hot'))
    ],
    [
      'restores controls, which no build does',
      stored => withProgram(stored, cells => cells.map(cell => ({...cell, restoreControls: []})))
    ],
    [
      'holds an editor-only non-executable owner',
      stored => withProgram(stored, cells => cells.map(cell => ({name: cell.name, kind: 'held'})))
    ],
    ['names one program cell twice', stored => withProgram(stored, cells => [...cells, cells[0]])],
    ['holds prose for a cell its notebook lacks', stored => withRenamedEntry(stored, 'text')],
    ['holds sources for a cell its notebook lacks', stored => withRenamedEntry(stored, 'sources')],
    ['holds problems for a cell its notebook lacks', stored => withRenamedEntry(stored, 'problems')],
    [
      'holds prose for a cell named for an `Object` member its notebook lacks',
      stored => withRenamedEntry(stored, 'text', 'constructor')
    ],
    [
      'is of a notebook with two cells of one name',
      stored => ({...stored, notebook: FIXTURE_TEXT.replace('{#hot}', '{#peak}')}),
      FIXTURE_TEXT.replace('{#hot}', '{#peak}')
    ]
  ])(
    "reads a build that %s as malformed, in a reader's words",
    async (_case, change, expected = FIXTURE_TEXT) => {
      const stored = await writeFixture();

      expect(readReaderBuild(change(stored), expected)).toEqual({
        kind: 'malformed',
        message: UNREADABLE_PAGE
      });
    }
  );

  test.each([null, undefined, 'a build', 42, [], {version: '4'}])(
    'never throws, reading %j as malformed',
    value => {
      expect(readReaderBuild(value, FIXTURE_TEXT).kind).toBe('malformed');
    }
  );

  test('keeps an attribute holding a value and a diagram through JSON', async () => {
    const source = await prepareFixtureSource(readFixtureNotebook(ATTRIBUTE_TEXT));

    const reading = readReaderBuild(throughJson(writeReaderBuild(source, ATTRIBUTE_TEXT)), ATTRIBUTE_TEXT);

    expect(source.text.templates['intro']?.slots.map(slot => Object.keys(slot)[0])).toEqual(
      expect.arrayContaining(['attribute', 'diagram'])
    );
    expect(reading).toEqual({kind: 'read', source});
  });
});

/*
 * Helpers.
 */

/** The value a host gets back after writing a build as JSON and reading the JSON again. */
function throughJson(value: unknown): StoredJson {
  return JSON.parse(JSON.stringify(value)) as StoredJson;
}

async function writeFixture(text: string = FIXTURE_TEXT): Promise<StoredJson> {
  return throughJson(writeReaderBuild(await prepareFixtureSource(readFixtureNotebook(text)), text));
}

function readStored(stored: StoredJson, text: string): NotebookReaderSource {
  const reading = readReaderBuild(stored, text);
  if (reading.kind !== 'read') {
    throw new Error(`The stored build didn't read: ${reading.message}`);
  }
  return reading.source;
}

function withProgram(
  stored: StoredJson,
  change: (cells: StoredJson['program']['cells']) => StoredJson['program']['cells']
): StoredJson {
  return {...stored, program: {...stored.program, cells: change(stored.program.cells)}};
}

/** `stored` with the first entry of one of its records renamed to `name`, a cell its notebook lacks. */
function withRenamedEntry(
  stored: StoredJson,
  part: 'text' | 'sources' | 'problems',
  name = 'ghost'
): StoredJson {
  const rename = (record: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(record).map(([key, value], index) => [index === 0 ? name : key, value])
    );
  if (part === 'text') {
    return {...stored, text: {...stored.text, templates: rename(stored.text.templates)}};
  }
  return {...stored, [part]: rename(stored[part])};
}

function listModuleIds(output: Awaited<ReturnType<typeof build>>): readonly string[] {
  const results = Array.isArray(output) ? output : [output];
  return results
    .flatMap(result =>
      'output' in result ? result.output.flatMap(chunk => ('moduleIds' in chunk ? chunk.moduleIds : [])) : []
    )
    .filter(id => !id.startsWith('\0'));
}
