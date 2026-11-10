import {readFileSync} from 'node:fs';

import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {beforeAll, describe, expect, it} from 'vite-plus/test';

import {buildNotebook} from '#/buildNotebook.ts';
import type {CompileTools} from '#/compileTools.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import type {FakeResponse} from '#/fakeFetch.fixture.ts';
import {loadCompileTools} from '#/node.ts';
import type {BuiltNotebook} from '#/types/compile.ts';
import type {CellSpan} from '#/types/language.ts';

/*
 * Types.
 */

type AuthoredCell = {readonly language: string; readonly name: string; readonly source: string};

/*
 * Constants.
 */

const PACKAGE_RESPONSES: Readonly<Record<string, FakeResponse>> = JSON.parse(
  readFileSync(new URL('../fixtures/esm-sh.responses.json', import.meta.url), 'utf8')
) as Record<string, FakeResponse>;

/*
 * Tests.
 */

describe('published definition positions', () => {
  let tools: CompileTools;

  beforeAll(async () => {
    tools = await loadCompileTools({fetch: createFakeFetch(PACKAGE_RESPONSES)});
  });

  it('keeps raw export names and authored UTF-16 spans without publishing erased types', async () => {
    const source = [
      '// 😀 drawing is mentioned before its declaration.',
      'export const drawing = 3;',
      'const local = 4;',
      'export {local as "__proto__", local as "constructor", local as "a:b%列😀"};',
      'export type Hidden = number;',
      'export default function named() { return drawing; }'
    ].join('\r\n');
    const notebook = readNotebook([{language: 'ts', name: 'source', source}]);
    const authored = readSource(notebook, 'source');
    const built = await readBuild(tools, notebook);

    expect(built.definitionPositionsByCell).toEqual(
      new Map([
        [
          'source',
          new Map([
            ['drawing', tokenSpan(authored, 'const drawing', 'drawing')],
            ['__proto__', tokenSpan(authored, '"__proto__"', '"__proto__"')],
            ['constructor', tokenSpan(authored, '"constructor"', '"constructor"')],
            ['a:b%列😀', tokenSpan(authored, '"a:b%列😀"', '"a:b%列😀"')],
            ['default', tokenSpan(authored, 'function named', 'named')]
          ])
        ]
      ])
    );
  });

  it('uses native authored definitions when JSX prevents lexical export discovery', async () => {
    const notebook = readNotebook([
      {
        language: 'ts',
        name: 'drawing',
        source: [
          '// 😀 preview is mentioned before its declaration.',
          'const local = 4;',
          'export const preview = <p>{local}</p>;',
          'export {local as "odd name"};',
          'export default () => 8;'
        ].join('\r\n')
      }
    ]);
    const source = readSource(notebook, 'drawing');
    const built = await readBuild(tools, notebook);
    const defaultFrom = source.indexOf('export default');

    expect(built.definitionPositionsByCell).toEqual(
      new Map([
        [
          'drawing',
          new Map([
            ['preview', tokenSpan(source, 'const preview', 'preview')],
            ['odd name', tokenSpan(source, 'const local', 'local')],
            ['default', {from: defaultFrom, to: defaultFrom + 'export default () => 8;'.length}]
          ])
        ]
      ])
    );
  });

  it('publishes genuine Python and R spans but no synthetic table, SQL or text declarations', async () => {
    const notebook = readNotebook([
      {
        language: 'py',
        name: 'values',
        source: '# 😀\r\nvalue: int = 21\r\n__all__ = ["value"]'
      },
      {language: 'r', name: 'analysis', source: "# 😀\r\n#' @export\r\n`odd name` <- 3"},
      {language: 'csv', name: 'measurements', source: 'rows,Row,byKey\n1,2,3'},
      {language: 'sql', name: 'query', source: 'select 1 as rows, 2 as "Row", 3 as "byKey"'}
    ]);
    const built = await readBuild(tools, notebook);

    expect(built.definitionPositionsByCell).toEqual(
      new Map([
        ['values', new Map([['value', tokenSpan(readSource(notebook, 'values'), 'value:', 'value')]])],
        [
          'analysis',
          new Map([['odd name', tokenSpan(readSource(notebook, 'analysis'), '`odd name`', 'odd name')]])
        ]
      ])
    );
  });

  it('binds native fallback spans to each built source snapshot after a replacement', async () => {
    const first = readNotebook([
      {language: 'ts', name: 'drawing', source: 'export const preview = <p>First</p>;'}
    ]);
    const firstSource = readSource(first, 'drawing');
    const oldBuild = await readBuild(tools, first);
    const second = readNotebook([
      {
        language: 'ts',
        name: 'drawing',
        source: '// 😀 a later snapshot\r\nexport const renamed = <p>Second</p>;'
      }
    ]);
    const secondSource = readSource(second, 'drawing');
    const newBuild = await readBuild(tools, second);

    expect(newBuild.definitionPositionsByCell).toEqual(
      new Map([['drawing', new Map([['renamed', tokenSpan(secondSource, 'const renamed', 'renamed')]])]])
    );
    expect(oldBuild.definitionPositionsByCell).toEqual(
      new Map([['drawing', new Map([['preview', tokenSpan(firstSource, 'const preview', 'preview')]])]])
    );
  });
});

/*
 * Helpers.
 */

function readNotebook(cells: readonly AuthoredCell[]): Notebook {
  const read = readNotebookFile(
    [
      '---',
      'typerion: 1',
      '---',
      ...cells.flatMap(cell => ['```' + cell.language + ' {#' + cell.name + '}', cell.source, '```']),
      '',
      'Prose mentions rows, Row and byKey.',
      ''
    ].join('\n')
  );
  if (read.notebook === undefined) {
    throw new Error(`Expected the authored notebook to read: ${JSON.stringify(read.problems)}.`);
  }
  return read.notebook;
}

function readSource(notebook: Notebook, name: string): string {
  const cell = notebook.cells.find(candidate => candidate.name === name);
  if (cell === undefined) {
    throw new Error(`The notebook has no cell named ${name}.`);
  }
  return cell.source;
}

async function readBuild(tools: CompileTools, notebook: Notebook): Promise<BuiltNotebook> {
  const result = await buildNotebook(tools, notebook, async () => ({kind: 'missing'}));
  if (result.built === undefined) {
    throw new Error(`The authored notebook did not build: ${JSON.stringify(result.problems)}.`);
  }
  return result.built;
}

function tokenSpan(source: string, declaration: string, token: string): CellSpan {
  const declarationFrom = source.indexOf(declaration);
  if (declarationFrom < 0) {
    throw new Error(`The authored source has no ${declaration}.`);
  }
  const from = declarationFrom + declaration.indexOf(token);
  return {from, to: from + token.length};
}
