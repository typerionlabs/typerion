import {readFileSync} from 'node:fs';

import {beforeAll, describe, expect, it} from 'vite-plus/test';

import {buildNotebook} from '#/buildNotebook.ts';
import type {CompileTools} from '#/compileTools.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import {loadCompileTools} from '#/node.ts';
import {
  computeImportPinLockSource,
  createImportNotebookSource,
  publishImportNotebook,
  readImportNotebook,
  resolveImportSnapshots
} from '#/notebookImports.fixture.ts';
import type {DependencyResolver} from '#/types/compile.ts';

/*
 * Constants.
 */

const ENTRY = 'typerion:@milo/analysis';
const BASE = 'typerion:@milo/base';
const ROOT_SOURCE = `---
typerion: 1
---

\`\`\`ts {#helper}
export const value = 'root';
\`\`\`

\`\`\`ts {#use}
import {answer} from '${ENTRY}';
export const exact: 42 = answer;
\`\`\`
`;

/*
 * Tests.
 */

describe('published notebook imports', () => {
  let tools: CompileTools;

  beforeAll(async () => {
    tools = await loadCompileTools({fetch: refuseUnexpectedFetch});
  });

  it('checks the last code cell and its reachable siblings in their own notebook', async () => {
    const snapshot = await publishImportNotebook(`---
typerion: 1
---

\`\`\`ts {#unused}
import {missing} from 'typerion:@milo/unavailable';
export const bad: string = 1;
\`\`\`

\`\`\`ts {#helper}
export const value = 42;
\`\`\`

\`\`\`ts {#result}
import {value} from 'cell:helper';
export {value as answer};
\`\`\`

<!-- cell conclusion -->
This final prose cell exports no values.
`);
    const result = await buildNotebook(
      tools,
      readImportNotebook(ROOT_SOURCE),
      resolveImportSnapshots(new Map([[ENTRY, snapshot]]))
    );
    expect(result.problems).toEqual([]);
    expect(result.built).toBeDefined();
  });

  it('checks a transitive published notebook through its pinned source graph', async () => {
    const base = await publishImportNotebook(createImportNotebookSource('export const value = 42;'));
    const snapshot = await publishImportNotebook(
      createImportNotebookSource(`export {value as answer} from '${BASE}';`, {[BASE]: base.sha256})
    );
    const result = await buildNotebook(
      tools,
      readImportNotebook(ROOT_SOURCE),
      resolveImportSnapshots(
        new Map([
          [ENTRY, snapshot],
          [BASE, base]
        ])
      )
    );
    expect(result.problems).toEqual([]);
    expect(result.built).toBeDefined();
  });

  it('checks the locked snapshot rather than a later publication', async () => {
    const pinned = await publishImportNotebook(createImportNotebookSource('export const answer = 42;'));
    const latest = await publishImportNotebook(createImportNotebookSource("export const answer = 'later';"));
    const root = readImportNotebook(ROOT_SOURCE + computeImportPinLockSource({[ENTRY]: pinned.sha256}));
    const resolve: DependencyResolver = async (specifier, hash) =>
      specifier === ENTRY
        ? {kind: 'notebook', snapshot: hash === pinned.sha256 ? pinned : latest}
        : {kind: 'missing'};
    const result = await buildNotebook(tools, root, resolve);
    expect(result.problems).toEqual([]);
    expect(result.built).toBeDefined();
  });

  it.each(['claim', 'source', 'manifest'] as const)(
    'refuses a mismatched snapshot %s before using its exports',
    async change => {
      const original = await publishImportNotebook(createImportNotebookSource('export const answer = 42;'));
      const snapshot = {
        ...original,
        ...(change === 'claim' ? {sha256: '0'.repeat(64)} : {}),
        ...(change === 'source' ? {source: createImportNotebookSource('export const answer = 43;')} : {}),
        ...(change === 'manifest'
          ? {manifest: [{path: 'data/input.csv', sha256: 'a'.repeat(64), bytes: 1}]}
          : {})
      };
      const result = await buildNotebook(
        tools,
        readImportNotebook(ROOT_SOURCE),
        resolveImportSnapshots(new Map([[ENTRY, snapshot]]))
      );
      expect(result.built).toBeUndefined();
      expect(result.problems).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'cell',
            cell: 'use',
            severity: 'error',
            code: 'notebook-hash-mismatch'
          })
        ])
      );
    }
  );

  it('refuses an unpinned transitive notebook instead of silently following its latest source', async () => {
    const snapshot = await publishImportNotebook(
      createImportNotebookSource(`export {value as answer} from '${BASE}';`)
    );
    const base = await publishImportNotebook(createImportNotebookSource('export const value = 42;'));
    const result = await buildNotebook(
      tools,
      readImportNotebook(ROOT_SOURCE),
      resolveImportSnapshots(
        new Map([
          [ENTRY, snapshot],
          [BASE, base]
        ])
      )
    );
    expect(result.built).toBeUndefined();
    expect(result.problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'cell',
          cell: 'use',
          severity: 'error',
          code: 'notebook-import-unpinned'
        })
      ])
    );
  });
  it.each(['checked', 'unchecked'])(
    'keeps the imported JSX runtime on its own npm version (%s)',
    async mode => {
      const responses = Object.fromEntries(
        ['18.0.0', '19.0.0'].flatMap(version => {
          const url = `https://esm.sh/react@${version}/jsx-runtime.d.ts`;
          const owner = version === '18.0.0' ? 'child' : 'root';
          return [
            [
              `HEAD https://esm.sh/react@${version}/jsx-runtime?target=es2022`,
              {
                headers: {'x-typescript-types': url}
              }
            ],
            [
              `GET ${url}`,
              {
                text: `export namespace JSX { export type Element = {readonly owner: '${owner}'}; export interface IntrinsicElements {div: {}} }`
              }
            ]
          ];
        })
      );
      const fresh = await loadCompileTools({fetch: createFakeFetch(responses)});
      const source =
        mode === 'unchecked'
          ? readFileSync(
              new URL('../fixtures/notebook-imports/unchecked-jsx.typerion.md', import.meta.url),
              'utf8'
            )
          : createImportNotebookSource('export const view = <div />;') +
            '\n```toml {.lock}\n[npm]\nreact = "18.0.0"\n```\n';
      const snapshot = await publishImportNotebook(source);
      const root = readImportNotebook(
        createImportNotebookSource(
          `import {view} from '${ENTRY}'; export const owner: 'child' = view.owner;`
        ) + '\n```toml {.lock}\n[npm]\nreact = "19.0.0"\n```\n'
      );
      const result = await buildNotebook(fresh, root, resolveImportSnapshots(new Map([[ENTRY, snapshot]])));
      expect(result.problems).toEqual([]);
    }
  );

  it('keeps an authored JSX import-source subpath when pinning its runtime', async () => {
    const responses = Object.fromEntries(
      ['', '/adapter'].flatMap(subpath => {
        const module = `https://esm.sh/jsx-adapter@1.0.0${subpath}/jsx-runtime`;
        const owner = subpath === '' ? 'wrong' : 'child';
        return [
          [`HEAD ${module}?target=es2022`, {headers: {'x-typescript-types': `${module}.d.ts`}}],
          [
            `GET ${module}.d.ts`,
            {
              text: `export namespace JSX { export type Element = {readonly owner: '${owner}'}; export interface IntrinsicElements {div: {}} }`
            }
          ]
        ];
      })
    );
    const fresh = await loadCompileTools({fetch: createFakeFetch(responses)});
    const snapshot = await publishImportNotebook(
      createImportNotebookSource(
        '/** @jsxImportSource jsx-adapter/adapter */\nexport const view = <div />;'
      ) + '\n```toml {.lock}\n[npm]\njsx-adapter = "1.0.0"\n```\n'
    );
    const root = readImportNotebook(
      createImportNotebookSource(`import {view} from '${ENTRY}'; export const owner: 'child' = view.owner;`)
    );
    const result = await buildNotebook(fresh, root, resolveImportSnapshots(new Map([[ENTRY, snapshot]])));
    expect(result.problems).toEqual([]);
  });

  it('refuses an imported npm dependency without its own pin instead of borrowing the root pin', async () => {
    const url = 'https://esm.sh/react@19.0.0/jsx-runtime.d.ts';
    const fresh = await loadCompileTools({
      fetch: createFakeFetch({
        'HEAD https://esm.sh/react@19.0.0/jsx-runtime?target=es2022': {
          headers: {'x-typescript-types': url}
        },
        [`GET ${url}`]: {
          text: "export namespace JSX { export type Element = {readonly owner: 'root'}; export interface IntrinsicElements {div: {}} }"
        }
      })
    });
    const snapshot = await publishImportNotebook(createImportNotebookSource('export const view = <div />;'));
    const root = readImportNotebook(
      createImportNotebookSource(`import {view} from '${ENTRY}'; export const owner: 'root' = view.owner;`) +
        '\n```toml {.lock}\n[npm]\nreact = "19.0.0"\n```\n'
    );
    const result = await buildNotebook(fresh, root, resolveImportSnapshots(new Map([[ENTRY, snapshot]])));
    expect(result.problems).toEqual([
      expect.objectContaining({kind: 'notebook', code: 'notebook-package-unpinned', severity: 'error'})
    ]);
    expect(result.built).toBeUndefined();
  });

  it('refuses a below-cell dependency inside a published closure', async () => {
    const snapshot = await publishImportNotebook(`---
typerion: 1
---

\`\`\`ts {#helper}
import {answer} from 'cell:result';
export function read(): number { return answer; }
\`\`\`

\`\`\`ts {#result}
import {read} from 'cell:helper';
export const answer: number = read();
\`\`\`
`);
    const root = readImportNotebook(
      createImportNotebookSource(`import {answer} from '${ENTRY}'; export const value: number = answer;`)
    );
    const result = await buildNotebook(tools, root, resolveImportSnapshots(new Map([[ENTRY, snapshot]])));
    expect(result.problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({kind: 'notebook', code: 'import-from-below', severity: 'error'})
      ])
    );
    expect(result.built).toBeUndefined();
  });
  it('scopes imports in unchecked JSX without borrowing root cells', async () => {
    const snapshot = await publishImportNotebook(
      readFileSync(
        new URL('../fixtures/notebook-imports/unchecked-jsx-sibling.typerion.md', import.meta.url),
        'utf8'
      )
    );
    const result = await buildNotebook(
      tools,
      readImportNotebook(ROOT_SOURCE),
      resolveImportSnapshots(new Map([[ENTRY, snapshot]]))
    );
    expect(result.problems).toEqual([]);
  });
  it('keeps an anonymous default export on the public notebook entry', async () => {
    const snapshot = await publishImportNotebook(createImportNotebookSource('export default 42 as const;'));
    const root = readImportNotebook(
      createImportNotebookSource(`import answer from '${ENTRY}'; export const value: 42 = answer;`)
    );
    const result = await buildNotebook(tools, root, resolveImportSnapshots(new Map([[ENTRY, snapshot]])));
    expect(result.problems).toEqual([]);
  });

  it('keeps the exact quoted Lua notebook path and checks its exported values', async () => {
    const snapshot = await publishImportNotebook(
      '---\ntyperion: 1\n---\n```lua {#entry}\nreturn {value=42}\n```\n'
    );
    const root = readImportNotebook(
      '---\ntyperion: 1\n---\n```lua {#use}\nreturn {value=require("typerion.lab.lua-fits").value}\n```\n```ts {#consumer}\nimport {value} from "cell:use";\nexport const wrong: string = value;\n```\n'
    );
    const result = await buildNotebook(
      tools,
      root,
      resolveImportSnapshots(new Map([['typerion:lab/lua-fits', snapshot]]))
    );
    expect(result.problems.filter(problem => problem.kind === 'cell' && problem.cell === 'use')).toEqual([]);
    expect(result.problems).toEqual(
      expect.arrayContaining([expect.objectContaining({kind: 'cell', cell: 'consumer', severity: 'error'})])
    );
  });
});

/*
 * Helpers.
 */

async function refuseUnexpectedFetch(): Promise<Response> {
  throw new Error('These notebooks import no external packages.');
}
