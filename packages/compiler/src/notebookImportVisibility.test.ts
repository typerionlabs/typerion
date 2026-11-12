import {beforeAll, describe, expect, it} from 'vite-plus/test';

import {buildNotebook, listStoppedCells} from '#/buildNotebook.ts';
import type {CompileTools} from '#/compileTools.ts';
import {loadCompileTools} from '#/node.ts';
import {
  createImportNotebookSource,
  publishImportNotebook,
  readImportNotebook,
  resolveImportSnapshots
} from '#/notebookImports.fixture.ts';

/*
 * Constants.
 */

const ENTRY = 'typerion:@milo/analysis';
const ROOT_SOURCE = createImportNotebookSource(
  `import {answer} from '${ENTRY}'; export const exact: 42 = answer;`
);

/*
 * Tests.
 */

describe('resolved notebook import visibility', () => {
  let tools: CompileTools;

  beforeAll(async () => {
    tools = await loadCompileTools({
      fetch: async () => {
        throw new Error('These notebooks import no external packages.');
      }
    });
  });

  it.each(['private', 'relative', 'cell-prefix'] as const)(
    'keeps non-exported sibling modules private through %s imports',
    async route => {
      const snapshot = await publishImportNotebook(`---
typerion: 1
---

\`\`\`ts {#helper}
export const secret = 42;
\`\`\`

\`\`\`ts {#result}
import {secret} from 'cell:helper';
export const answer = secret;
\`\`\`
`);
      const resolve = resolveImportSnapshots(new Map([[ENTRY, snapshot]]));
      const initial = await buildNotebook(tools, readImportNotebook(ROOT_SOURCE), resolve);
      const helper = initial.built?.dependencies?.notebooks[0]?.moduleByCell.get('helper');
      if (helper === undefined) {
        throw new Error('The real public import did not capture its helper module.');
      }
      const physical = `../deps/${helper.slice('typerion:'.length)}`;
      const specifier = {private: helper, relative: physical, 'cell-prefix': `cell:${physical}`}[route];
      const root = readImportNotebook(
        createImportNotebookSource(
          `import {answer} from '${ENTRY}'; import {secret} from ${JSON.stringify(specifier)}; export const leaked: 42 = secret;`
        )
      );
      const result = await buildNotebook(tools, root, resolve);
      expect(result.problems).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'cell',
            cell: 'result',
            code: route === 'cell-prefix' ? 'cell-import-invalid' : 'notebook-import-private',
            severity: 'error'
          })
        ])
      );
      expect(listStoppedCells(result.problems)).toEqual(new Set(['result']));
    }
  );
  it('refuses a cell reference that escapes a captured owner into root cells', async () => {
    const snapshot = await publishImportNotebook(
      createImportNotebookSource("export {value as answer} from 'cell:../../../../../cells/helper';")
    );
    const root = readImportNotebook(`---
typerion: 1
---

\`\`\`ts {#helper}
export const value = 'root';
\`\`\`

\`\`\`ts {#use}
import {answer} from '${ENTRY}';
export const exact: 'root' = answer;
\`\`\`
`);
    const result = await buildNotebook(tools, root, resolveImportSnapshots(new Map([[ENTRY, snapshot]])));
    expect(result.problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({kind: 'notebook', code: 'cell-import-invalid', severity: 'error'})
      ])
    );
    expect(result.built).toBeUndefined();
  });
});
