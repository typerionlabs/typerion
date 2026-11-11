import {describe, expect, it} from 'vite-plus/test';

import {buildNotebook} from '#/buildNotebook.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import {loadCompileTools} from '#/node.ts';
import {computeImportedCellSpecifier} from '#/notebookImportModules.ts';
import {publishImportNotebook, readImportNotebook} from '#/notebookImports.fixture.ts';

const ENTRY = 'typerion:lab/react-owner';

const RESPONSES = {
  ...Object.fromEntries(
    ['18.0.0', '19.0.0'].flatMap(version => {
      const url = `https://esm.sh/react@${version}/index.d.ts`;
      const owner = version === '18.0.0' ? 'child' : 'root';
      return [
        [
          `HEAD https://esm.sh/react@${version}?target=es2022`,
          {headers: {'x-typescript-types': url, 'x-esm-path': `/react@${version}/es2022/react.mjs`}}
        ],
        [`GET ${url}`, {text: `export type ReactNode = {owner: '${owner}'};`}]
      ];
    })
  ),
  'HEAD https://esm.sh/react-dom@18.0.0/client?target=es2022': {
    headers: {
      'x-typescript-types': 'https://esm.sh/react-dom@18.0.0/client.d.ts',
      'x-esm-path': '/react-dom@18.0.0/es2022/client.mjs'
    }
  },
  'GET https://esm.sh/react-dom@18.0.0/client.d.ts': {
    text: 'export declare function createRoot(container: Element): {render(node: unknown): void; unmount(): void};'
  }
};

describe('published notebook React types', () => {
  it('rejects the root React node in a child pinned to React 18', async () => {
    const snapshot = await publishImportNotebook(
      childSource(`
import {mount} from 'typerion:react';
const wrong: {owner: 'root'} = {owner: 'root'};
mount(wrong);
export const answer = 42;
`)
    );
    const tools = await loadCompileTools({fetch: createFakeFetch(RESPONSES)});
    const result = await buildNotebook(tools, rootNotebook('19.0.0'), async specifier =>
      specifier === ENTRY ? {kind: 'notebook', snapshot} : {kind: 'missing'}
    );

    expect(result.packageFailures).toEqual([]);
    expect(result.built).toBeUndefined();
    expect(result.problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'notebook',
          severity: 'error',
          code: 'ts2345',
          message: expect.stringContaining(computeImportedCellSpecifier(ENTRY, snapshot.sha256, 'result'))
        })
      ])
    );
  });

  it.each(['18.0.0', '19.0.0'])(
    'accepts the child React node with root React %s and exposes the typed entry',
    async rootVersion => {
      const snapshot = await publishImportNotebook(
        childSource(`
import {mount} from 'typerion:react';
mount({owner: 'child'});
export const answer = 42;
`)
      );
      const tools = await loadCompileTools({fetch: createFakeFetch(RESPONSES)});
      const result = await buildNotebook(tools, rootNotebook(rootVersion), async specifier =>
        specifier === ENTRY ? {kind: 'notebook', snapshot} : {kind: 'missing'}
      );

      expect(result.packageFailures).toEqual([]);
      expect(result.problems).toEqual([]);
      expect(result.built?.javascriptByCell.get('result')).toBeDefined();
      expect(result.built?.dependencies?.notebooks[0]?.specifier).toBe(ENTRY);
    }
  );
});

function childSource(source: string): string {
  return `---
typerion: 1
---

\`\`\`ts {#result}
${source}
\`\`\`

\`\`\`toml {.lock}
[npm]
react = "18.0.0"
react-dom = "18.0.0"
\`\`\`
`;
}

function rootNotebook(version: string) {
  const owner = version === '18.0.0' ? 'child' : 'root';
  return readImportNotebook(`---
typerion: 1
---

\`\`\`ts {#result}
import type {ReactNode} from 'react';
import {answer} from '${ENTRY}';
export const rootNode: ReactNode = {owner: '${owner}'};
export const exact: 42 = answer;
\`\`\`

\`\`\`toml {.lock}
[npm]
react = "${version}"
\`\`\`
`);
}
