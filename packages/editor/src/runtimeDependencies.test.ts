import type {BuiltNotebook} from '@typerionlabs/compiler';
import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {capturedGraphSchema, checkRunBindings} from '@typerionlabs/runtime/schemas';
import * as v from 'valibot';
import {expect, test} from 'vitest';

import {computeRuntimeDependencies} from '#/runtimeDependencies.ts';

/*
 * Types.
 */

type CompiledDependencies = NonNullable<BuiltNotebook['dependencies']>;

/*
 * Constants.
 */

const STARS = 'typerion:examples/stars';
const HASH = 'a'.repeat(64);
const ENTRY = `typerion:_/${HASH}/examples/stars/_exports`;
const LIGHT = `typerion:_/${HASH}/examples/stars/light`;
const BRIGHTEST = `typerion:_/${HASH}/examples/stars/brightest`;
const PROSE = `typerion:_/${HASH}/examples/stars/prose`;
const EXPORTS = `typerion:_/${HASH}/examples/stars/exports`;

const OWNER = readNotebook(`---
typerion: 1
---

\`\`\`ts {#light}
export const peak = 500;
\`\`\`

\`\`\`sql {#brightest}
select 1 as value
\`\`\`

<!-- cell prose -->
The peak is \${cell.light.peak} nm.

\`\`\`ts {#exports}
export {peak} from 'cell:light';
\`\`\`
`);

const GRAPH: CompiledDependencies = {
  imports: new Map([[STARS, ENTRY]]),
  javascriptByModule: new Map([
    [ENTRY, `export * from '${EXPORTS}';`],
    [LIGHT, 'export const peak = 500;'],
    [BRIGHTEST, 'export const rows = [];'],
    [PROSE, `import {peak} from '${LIGHT}';\nexport default [peak];`],
    [EXPORTS, `export {peak} from '${LIGHT}';`]
  ]),
  valueExportsByModule: new Map(),
  notebooks: [
    {
      specifier: STARS,
      snapshot: {source: '', sha256: HASH, manifest: []},
      notebook: OWNER,
      entryModule: ENTRY,
      moduleByCell: new Map([
        ['light', LIGHT],
        ['brightest', BRIGHTEST],
        ['prose', PROSE],
        ['exports', EXPORTS]
      ]),
      imports: new Map(),
      moduleUrlByPackage: new Map()
    }
  ]
};

/*
 * Tests.
 */

test("the graph the runtime takes passes the runtime's own schema, with text and SQL cells among an import's", () => {
  const captured = computeRuntimeDependencies(GRAPH, [
    {name: 'root', javascript: `import {peak} from '${STARS}';\nexport const twice = peak * 2;`},
    {name: 'model', language: 'python', source: 'x = 1', packages: undefined}
  ]);
  if (captured.kind !== 'captured') {
    throw new Error(captured.reason);
  }
  const {dependencies} = captured;

  expect(v.safeParse(capturedGraphSchema, dependencies).issues).toBeUndefined();
  expect(dependencies.modules.map(module => module.specifier)).toEqual([
    ENTRY,
    LIGHT,
    BRIGHTEST,
    PROSE,
    EXPORTS
  ]);
  expect(dependencies.importsByCell).toEqual({root: [STARS], model: []});
  expect(dependencies.notebooks[0]?.cells.find(cell => cell.module === BRIGHTEST)?.language).toBe('sql');
});

test('a run that imports a notebook takes its Python and R cells, with the cells and notebooks each one reads', () => {
  const cells = [
    {name: 'root', javascript: `import {peak} from '${STARS}';\nexport const twice = peak * 2;`},
    {name: 'base', language: 'python', source: 'base = 20\n__all__ = ["base"]', packages: undefined},
    {
      name: 'derived',
      language: 'python',
      source: 'from cell.base import base\ntotal = base + 1',
      packages: undefined
    },
    {
      name: 'plot',
      language: 'r',
      source: 'x <- typerion.examples.stars::stars\ny <- cell.base::base\nz <- typerion.examples.stars::peak',
      packages: undefined
    }
  ] as const;
  const captured = computeRuntimeDependencies(GRAPH, cells);
  if (captured.kind !== 'captured') {
    throw new Error(captured.reason);
  }

  expect(captured.dependencies.importsByCell).toEqual({
    root: [STARS],
    base: [],
    derived: ['cell:base'],
    plot: ['cell:base', STARS]
  });
  expect(checkRunBindings(new Set(cells.map(cell => cell.name)), captured.dependencies, undefined)).toBe(
    true
  );
});

test("an imported notebook's Python cell refuses the run, naming the notebook and the cell", () => {
  const notebook = readNotebook(`---
typerion: 1
---

\`\`\`py {#fit}
slope = 2
\`\`\`
`);
  const owner = GRAPH.notebooks[0]!;
  const graph: CompiledDependencies = {
    ...GRAPH,
    notebooks: [
      {...owner, notebook, moduleByCell: new Map([['fit', `typerion:_/${HASH}/examples/stars/fit`]])}
    ]
  };

  expect(computeRuntimeDependencies(graph, [])).toEqual({
    kind: 'refused',
    reason: `${STARS} has the Python cell fit, which a notebook that imports it can't run yet.`
  });
});

/*
 * Helpers.
 */

function readNotebook(source: string): Notebook {
  const {notebook} = readNotebookFile(source);
  if (notebook === undefined) {
    throw new Error('The owner fixture must read.');
  }
  return notebook;
}
