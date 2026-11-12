import {buildNotebook} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {NotebookReader} from '@typerionlabs/editor/reader';
import {prepareNotebookReader} from '@typerionlabs/editor/reader/prepare';
import {readReaderBuild, writeReaderBuild} from '@typerionlabs/editor/schemas';
import {readNotebookFile} from '@typerionlabs/format';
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
    expect(html).toContain('<h2>Findings</h2>');
    expect(html).toContain('<strong>measured result</strong>');
    expect(html).toContain('class="katex"');
    expect(html).toContain('aria-label="Source 1"');
    expect(html).toContain('Prepared research');
    expect(html).toContain('CC BY 4.0');
    expect(html).toContain('data-pending="true"');
    expect(html).not.toContain('Server evaluated a live expression.');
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

/*
 * Helpers.
 */

/** The stored build of `NOTEBOOK_TEXT`, prepared from its own compile as a host prepares one. */
async function storeBuild() {
  const notebook = readNotebookFile(NOTEBOOK_TEXT).notebook;
  if (notebook === undefined) {
    throw new Error('The server reader fixture did not parse.');
  }
  const tools = await loadCompileTools();
  const build = await buildNotebook(tools, notebook, async () => ({kind: 'missing'}));
  expect(build.problems).toEqual([]);
  const source = await prepareNotebookReader({notebook, build, idPrefix: 'server-reader'});
  return writeReaderBuild(source, NOTEBOOK_TEXT);
}
