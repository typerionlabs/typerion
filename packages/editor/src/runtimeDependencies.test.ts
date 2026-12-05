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

test("the graph the runtime takes passes the runtime's own schema, with text and SQL cells among an import's", async () => {
  const captured = await computeRuntimeDependencies(GRAPH, [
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

test('a run that imports a notebook takes its Python and R cells, with the cells and notebooks each one reads', async () => {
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
  const captured = await computeRuntimeDependencies(GRAPH, cells);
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

test("an imported notebook's Python and R cells run from their source, with its own packages and pins", async () => {
  const notebook = readNotebook(`---
typerion: 1
---

\`\`\`py {#fit}
import numpy
slope = 2
__all__ = ['slope']
\`\`\`

\`\`\`r {#plot}
#' @export
scaled <- cell.fit::slope * 3
\`\`\`

\`\`\`toml {.lock}
[cran]
glue = "1.8.0"
\`\`\`
`);
  const slopeModule = `typerion:_/${HASH}/examples/stars/slopeModule`;
  const plotModule = `typerion:_/${HASH}/examples/stars/plot`;
  const owner = GRAPH.notebooks[0]!;
  const pythonPackages = {wheels: [], pyodide: [], modules: []};
  const graph: CompiledDependencies = {
    imports: new Map([[STARS, ENTRY]]),
    javascriptByModule: new Map([
      [ENTRY, `export * from '${plotModule}';`],
      [slopeModule, 'export {};'],
      [plotModule, 'export {};']
    ]),
    valueExportsByModule: new Map(),
    notebooks: [
      {
        ...owner,
        notebook,
        moduleByCell: new Map([
          ['fit', slopeModule],
          ['plot', plotModule]
        ]),
        pythonPackages
      }
    ]
  };
  const captured = await computeRuntimeDependencies(graph, []);
  if (captured.kind !== 'captured') {
    throw new Error(captured.reason);
  }
  const [imported] = captured.dependencies.notebooks;

  expect(imported?.cells).toEqual([
    {
      module: slopeModule,
      cell: {name: 'fit'},
      language: 'python',
      source: readSource(notebook, 'fit'),
      imports: []
    },
    {
      module: plotModule,
      cell: {name: 'plot'},
      language: 'r',
      source: readSource(notebook, 'plot'),
      imports: ['cell:fit']
    }
  ]);
  expect(imported?.pythonPackages).toBe(pythonPackages);
  expect(imported?.cranPins).toEqual({glue: {version: '1.8.0', sha256: undefined}});
  expect(captured.dependencies.modules.map(module => module.specifier)).toEqual([ENTRY]);
  expect(v.safeParse(capturedGraphSchema, captured.dependencies).issues).toBeUndefined();
});

// Its pair at check time is notebookImportPackages.test.ts's report of the same lock in the compiler.
test("an imported notebook whose CRAN lock the run can't take refuses, naming the notebook", async () => {
  const notebook = readNotebook(`---
typerion: 1
---

\`\`\`r {#plot}
#' @export
scaled <- 3
\`\`\`

\`\`\`toml {.lock}
[cran]
glue = "not a version"
\`\`\`
`);
  const plotModule = `typerion:_/${HASH}/examples/stars/plot`;
  const owner = GRAPH.notebooks[0]!;
  const graph: CompiledDependencies = {
    ...GRAPH,
    notebooks: [{...owner, notebook, moduleByCell: new Map([['plot', plotModule]])}]
  };

  expect(await computeRuntimeDependencies(graph, [])).toMatchObject({
    kind: 'refused',
    reason: `\`${STARS}\`: The lock's CRAN version for \`glue\`, \`not a version\`, isn't a version, so its R cells can't run here. Its author needs to fix its lock. Import it again once they have.`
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

function readSource(notebook: Notebook, cellName: string): string {
  const cell = notebook.cells.find(candidate => candidate.name === cellName);
  if (cell === undefined) {
    throw new Error(`The fixture has no cell ${cellName}.`);
  }
  return cell.source;
}
