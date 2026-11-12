import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {build} from 'vite';
import {describe, expect, test} from 'vite-plus/test';

import {NEWER_PAGE, UNREADABLE_PAGE} from '#/readerPage.ts';
import {FIXTURE_TEXT, prepareFixtureSource, readFixtureNotebook} from '#/schemas/readerBuild.fixture.ts';
import {READER_BUILD_VERSION, readReaderBuild, writeReaderBuild} from '#/schemas/readerBuild.ts';
import {renderTextTemplate} from '#/textRendering.ts';

/*
 * Types.
 */

type StoredJson = {
  version: number;
  notebook: string;
  program: {cells: {name: string; language?: string}[]};
  text: {templates: [string, unknown][]};
  sources: [string, unknown][];
  problems: [string, unknown][];
};

/*
 * Constants.
 */

const ENTRY = fileURLToPath(new URL('./readerBuild.ts', import.meta.url));

/** The build every version 4 reader must keep reading, as it was first written. */
const PINNED_V4 = new URL('./readerBuild.v4.fixture.json', import.meta.url);

const STARS = new URL('../../../library/src/notebooks/stars.typerion.md', import.meta.url);

/** Packages a host's worker may bundle behind this subpath: valibot, format's reader, runtime's schemas. */
const ALLOWED_PACKAGES =
  /\/node_modules\/(?:valibot|yaml|smol-toml|markdown-it|mdurl|uc\.micro|linkify-it|entities|punycode\.js|es-module-lexer|@lezer\/[a-z]+)\//;

/** Workspace code the subpath may reach: format, runtime's and python's schemas, and the page form. */
const ALLOWED_SOURCES =
  /\/packages\/(?:format\/src|runtime\/src\/(?:schemas|lib|frameShortcuts\.ts|theme\.ts)|python\/src|editor\/src\/(?:schemas|readerPage\.ts))\b/;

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

describe('readReaderBuild', () => {
  test.each([
    ['the fixture', FIXTURE_TEXT],
    ['stars', readFileSync(STARS, 'utf8')]
  ])('reads %s back exactly as it was written, through JSON', async (_name, text) => {
    const source = await prepareFixtureSource(readFixtureNotebook(text));

    const reading = readReaderBuild(throughJson(writeReaderBuild(source, text)), text);

    expect(reading).toEqual({kind: 'read', source});
  });

  test('keeps reading the version 4 build as it was first written', async () => {
    const written = throughJson(writeReaderBuild(await prepareFixtureSource(), FIXTURE_TEXT));
    const pinned: unknown = JSON.parse(readFileSync(PINNED_V4, 'utf8'));

    expect(written).toEqual(pinned);
    expect(readReaderBuild(pinned, FIXTURE_TEXT).kind).toBe('read');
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
    ['names one program cell twice', stored => withProgram(stored, cells => [...cells, cells[0]])],
    ['holds prose for a cell its notebook lacks', stored => withRenamedEntry(stored, 'text')],
    ['holds sources for a cell its notebook lacks', stored => withRenamedEntry(stored, 'sources')],
    ['holds problems for a cell its notebook lacks', stored => withRenamedEntry(stored, 'problems')],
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
    const source = await prepareFixtureSource();
    const template = await renderTextTemplate(
      '[peak ${peak}](https://example.test/${peak})\n\n```dot\ndigraph { a -> b }\n```'
    );
    const withTemplate = {...source, text: {...source.text, templates: new Map([['intro', template]])}};

    const reading = readReaderBuild(throughJson(writeReaderBuild(withTemplate, FIXTURE_TEXT)), FIXTURE_TEXT);

    expect(template.slots.map(slot => Object.keys(slot)[0])).toEqual(
      expect.arrayContaining(['attribute', 'diagram'])
    );
    expect(reading).toEqual({kind: 'read', source: withTemplate});
  });
});

/*
 * Helpers.
 */

/** The value a host gets back after writing a build as JSON and reading the JSON again. */
function throughJson(value: unknown): StoredJson {
  return JSON.parse(JSON.stringify(value)) as StoredJson;
}

async function writeFixture(): Promise<StoredJson> {
  return throughJson(writeReaderBuild(await prepareFixtureSource(), FIXTURE_TEXT));
}

function withProgram(
  stored: StoredJson,
  change: (cells: StoredJson['program']['cells']) => StoredJson['program']['cells']
): StoredJson {
  return {...stored, program: {...stored.program, cells: change(stored.program.cells)}};
}

/** `stored` with the first entry of one of its maps renamed to a cell its notebook lacks. */
function withRenamedEntry(stored: StoredJson, part: 'text' | 'sources' | 'problems'): StoredJson {
  const rename = (entries: [string, unknown][]) =>
    entries.map(([name, value], index) => [index === 0 ? 'ghost' : name, value] as [string, unknown]);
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
