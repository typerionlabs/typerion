import {buildNotebook} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {NotebookReader} from '@typerionlabs/editor/reader';
import type {NotebookReaderSource} from '@typerionlabs/editor/reader';
import {ReaderIsland} from '@typerionlabs/editor/reader-island';
import {paintReaderIsland} from '@typerionlabs/editor/reader-island/paint';
import {prepareNotebookReader} from '@typerionlabs/editor/reader/prepare';
import {readReaderBuild, writeReaderBuild} from '@typerionlabs/editor/schemas';
import {readNotebookFile} from '@typerionlabs/format';
import type {RecordedViewSnapshot} from '@typerionlabs/runtime/recording';
import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';

/*
 * Constants.
 */

const PREPARE_TIMEOUT_MS = 30_000;

const NOTEBOOK_TEXT = [
  '---',
  'typerion: 1',
  'title: Results before JavaScript',
  'summary: Prepared on the server.',
  '---',
  '',
  '<!-- cell opening -->',
  '',
  '## Findings',
  '',
  'A **measured result** uses $x^2$ and cites [@paper].',
  '',
  'Live value: ${(() => {throw new Error("Server evaluated a live expression.")})()}.',
  '',
  '```bibtex {.references}',
  '@misc{paper,title={Prepared research},licence={CC BY 4.0}}',
  '```',
  ''
].join('\n');

/**
 * Two prose cells, the first named for a member every object inherits, that cite two sources and own
 * two notes, beside a value both read. Each record a build holds has more than one key.
 */
const RECORDS_TEXT = [
  '---',
  'typerion: 1',
  'title: Records in any order',
  'summary: Read by key.',
  '---',
  '',
  '```ts {#peak}',
  'export const peak = 500;',
  '```',
  '',
  '<!-- cell constructor -->',
  '',
  'A **constructed** claim at ${cell.peak.peak} cites [@first].[^a]',
  '',
  '[^a]: The first note, citing [@second].',
  '',
  '<!-- cell closing -->',
  '',
  'A closing claim cites [@second] and [@first].[^b]',
  '',
  '[^b]: The second note.',
  '',
  '```bibtex {.references}',
  '@misc{first,title={First source}}',
  '@misc{second,title={Second source}}',
  '```',
  ''
].join('\n');

/** A slider above prose that reads it, as a reader island on a host page might show. */
const ISLAND_TEXT = [
  '---',
  'typerion: 1',
  'title: Brew',
  'summary: Coffee by the cup.',
  '---',
  '',
  '<!-- cell intro -->',
  '',
  '## Brewing',
  '',
  '```ts {#controls}',
  "import {slider} from 'typerion:input';",
  "export const strength = slider({label: 'Strength', min: 0, max: 20, value: 10, step: 1});",
  'export const level = strength.get();',
  '```',
  '',
  '<!-- cell said -->',
  '',
  'Brew at ${cell.controls.level}.',
  ''
].join('\n');

/** What a recorder kept of `ISLAND_TEXT`: its slider where the author set it, and the prose it fills. */
const ISLAND_RECORD: RecordedViewSnapshot = {
  version: 2,
  notebookHash: '',
  frameCssHash: '',
  cells: new Map([
    [
      'controls',
      {
        status: 'finished',
        logs: [],
        omittedLogs: 0,
        exports: [],
        controls: [
          {
            kind: 'slider',
            id: 0,
            label: 'Strength',
            min: 0,
            max: 20,
            step: 1,
            value: 10,
            defaultValue: 10,
            scale: 'linear',
            isReversed: false
          }
        ]
      }
    ],
    ['said', {status: 'finished', logs: [], omittedLogs: 0, exports: [], controls: [], text: ['10']}]
  ]),
  omitted: []
};

/*
 * Tests.
 */

test(
  'the first server paint of a stored build contains prepared prose, math and citations without evaluating live expressions',
  async () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
    const reading = readReaderBuild(JSON.parse(JSON.stringify(await storeBuild())), NOTEBOOK_TEXT);
    if (reading.kind !== 'read') {
      throw new Error(`The stored build didn't read: ${reading.message}`);
    }
    const html = renderToString(
      <NotebookReader source={reading.source} sandboxOrigin="https://reader.example.test" />
    );

    expect(html).toContain('Results before JavaScript');
    expect(html).toContain('Prepared on the server.');
    expect(html).toContain('<h2 id="findings" data-heading="0" tabindex="-1">Findings</h2>');
    expect(html).toContain('<strong>measured result</strong>');
    expect(html).toContain('class="katex"');
    expect(html).toContain('aria-label="Source 1"');
    expect(html).toContain('Prepared research');
    expect(html).toContain('CC BY 4.0');
    expect(html).toContain('data-pending="true"');
    expect(html).not.toContain('Server evaluated a live expression.');
    // React marks a boundary that suspended on the server, which only the client fills.
    expect(html).not.toContain('<!--$!-->');
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  },
  PREPARE_TIMEOUT_MS
);

test(
  'a server paint of a page form newer than the reader renders nothing from it, and needs no window',
  async () => {
    const reading = readReaderBuild(JSON.parse(JSON.stringify(await storeBuild())), NOTEBOOK_TEXT);
    if (reading.kind !== 'read') {
      throw new Error(`The stored build didn't read: ${reading.message}`);
    }
    const {source} = reading;
    const newer = {...source, page: {...source.page, version: source.page.version + 1}};

    const html = renderToString(
      <NotebookReader source={newer} sandboxOrigin="https://reader.example.test" />
    );

    expect(html).toBe('');
    expect(typeof window).toBe('undefined');
  },
  PREPARE_TIMEOUT_MS
);

test(
  'a stored build renders a cell named `constructor` as any other',
  async () => {
    const html = renderToString(
      <NotebookReader source={await readBuild(RECORDS_TEXT)} sandboxOrigin="https://reader.example.test" />
    );

    expect(html).toContain('<strong>constructed</strong>');
    expect(html).toContain('First source');
    expect(html).toContain('aria-label="Note 1"');
  },
  PREPARE_TIMEOUT_MS
);

test(
  'a stored build renders the same whatever order its records hold their keys in',
  async () => {
    const source = await readBuild(RECORDS_TEXT);
    const reversed = reverseKeys(source);

    expect(reversed).toEqual(source);
    expect(JSON.stringify(reversed)).not.toBe(JSON.stringify(source));
    expect(
      renderToString(<NotebookReader source={reversed} sandboxOrigin="https://reader.example.test" />)
    ).toBe(renderToString(<NotebookReader source={source} sandboxOrigin="https://reader.example.test" />));
  },
  PREPARE_TIMEOUT_MS
);

test(
  "the server paint of a recorded reader holds its recorded prose values, so they're read before JavaScript",
  async () => {
    const html = renderToString(
      <NotebookReader
        source={await readBuild(RECORDS_TEXT)}
        sandboxOrigin="https://reader.example.test"
        record={{
          version: 2,
          notebookHash: '',
          frameCssHash: '',
          cells: new Map([
            [
              'constructor',
              {status: 'finished', logs: [], omittedLogs: 0, exports: [], controls: [], text: ['500']}
            ]
          ]),
          omitted: []
        }}
      />
    );

    expect(html).toMatch(/claim at[^<]*(<[^>]+>)*500/u);
    expect(typeof window).toBe('undefined');
  },
  PREPARE_TIMEOUT_MS
);

test(
  "a reader island's server paint is its whole recorded notebook, its controls already native, with no window",
  async () => {
    const html = await paintReaderIsland('home', {
      source: await readBuild(ISLAND_TEXT),
      sandboxOrigin: 'https://reader.example.test',
      record: ISLAND_RECORD
    });

    expect(typeof window).toBe('undefined');
    expect(html).toMatch(/<h2[^>]*>Brewing<\/h2>/);
    expect(html).toMatch(/<input[^>]* type="range"[^>]* value="10"/);
    expect(html).toContain('>Strength</label>');
    expect(html).toMatch(/Brew at <data[^>]*>10<\/data>\./);
    const reactIds = [...html.matchAll(/ id="([^"]*R_[^"]*)"/g)].map(([, id]) => id);
    expect(reactIds.length).toBeGreaterThan(0);
    expect(reactIds.filter(id => !id?.includes('reader-island-home-'))).toEqual([]);
  },
  PREPARE_TIMEOUT_MS
);

test(
  "a reader island's server render needs its paint, and carries it once",
  async () => {
    const reader = {
      source: await readBuild(ISLAND_TEXT),
      sandboxOrigin: 'https://reader.example.test',
      record: ISLAND_RECORD
    };
    const html = await paintReaderIsland('home', reader);

    expect(() => renderToString(<ReaderIsland id="home" reader={reader} />)).toThrow(
      'Reader island "home" has no server paint to adopt here.'
    );
    const page = renderToString(<ReaderIsland id="home" html={html} reader={reader} />);
    expect(page.split('aria-label="Cell controls"')).toHaveLength(2);
  },
  PREPARE_TIMEOUT_MS
);

/*
 * Helpers.
 */

/** The reader's source a host reads back from the stored build of `text`. */
async function readBuild(text: string): Promise<NotebookReaderSource> {
  const reading = readReaderBuild(JSON.parse(JSON.stringify(await storeBuild(text))), text);
  if (reading.kind !== 'read') {
    throw new Error(`The stored build didn't read: ${reading.message}`);
  }
  return reading.source;
}

/** `value` with every object's keys in reverse order, arrays left in theirs. */
function reverseKeys<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(reverseKeys) as T;
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .toReversed()
      .map(([key, inner]) => [key, reverseKeys(inner)])
  ) as T;
}

/** The stored build of `text`, prepared from its own compile as a host prepares one. */
async function storeBuild(text: string = NOTEBOOK_TEXT) {
  const notebook = readNotebookFile(text).notebook;
  if (notebook === undefined) {
    throw new Error('The server reader fixture did not parse.');
  }
  const tools = await loadCompileTools();
  const build = await buildNotebook(tools, notebook, async () => ({kind: 'missing'}));
  expect(build.problems).toEqual([]);
  const source = await prepareNotebookReader({notebook, build, idPrefix: 'server-reader'});
  return writeReaderBuild(source, text);
}
