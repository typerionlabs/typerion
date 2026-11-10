import {buildNotebook} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {NotebookReader} from '@typerionlabs/editor/reader';
import {prepareNotebookReader} from '@typerionlabs/editor/reader/prepare';
import {readNotebookFile} from '@typerionlabs/format';
import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';

const PREPARE_TIMEOUT_MS = 30_000;

test(
  'the first server paint contains prepared prose, math and citations without evaluating live expressions',
  async () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
    const parsed = readNotebookFile(
      [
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
        ''
      ].join('\n')
    );
    if (parsed.notebook === undefined) {
      throw new Error(`The server reader fixture did not parse: ${JSON.stringify(parsed.problems)}`);
    }
    const notebook = {
      ...parsed.notebook,
      references: '@misc{paper,title={Prepared research},licence={CC BY 4.0}}'
    };
    const tools = await loadCompileTools();
    const build = await buildNotebook(tools, notebook, async () => ({kind: 'missing'}));
    expect(build.problems).toEqual([]);
    const source = await prepareNotebookReader({notebook, build, idPrefix: 'server-reader'});
    const html = renderToString(
      <NotebookReader source={source} sandboxOrigin="https://reader.example.test" />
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
