import {describe, expect, it} from 'vite-plus/test';

import {prepareCapturedGraph, retainCapturedGraph} from '#/lib/capturedGraph.ts';
import type {RunDependencies} from '#/schemas/capturedGraph.ts';
import type {RunCell} from '#/schemas/messages.ts';

/*
 * Constants.
 */

const PUBLIC_MODULE = 'typerion:milo/math';
const HASH = 'a'.repeat(64);
const OWNER = `typerion:_/${HASH}/milo/math`;
const HELPER = `${OWNER}/helper`;
const RESULT = `${OWNER}/result`;
const ENTRY = `${OWNER}/_exports`;
const SDK = `${OWNER}/_react`;
const ROOTS: readonly RunCell[] = [
  {name: 'left', javascript: `import {value} from '${PUBLIC_MODULE}'; export const answer = value;`},
  {name: 'right', javascript: `import {value} from '${PUBLIC_MODULE}'; export const answer = value + 1;`}
];

/*
 * Tests.
 */

describe('captured module manifests', () => {
  it('orders real prerequisites through forwarding modules without inventing bodies', () => {
    const graph = prepareCapturedGraph(ROOTS, createDependencies(), {});
    const names = graph.cells.map(cell => cell.name);

    expect(graph.inputsByCell.get('left')).toEqual([RESULT]);
    expect(graph.inputsByCell.get(RESULT)).toEqual([HELPER]);
    expect(names.indexOf(HELPER)).toBeLessThan(names.indexOf(RESULT));
    expect(names.indexOf(RESULT)).toBeLessThan(names.indexOf('left'));
    expect(names.indexOf(RESULT)).toBeLessThan(names.indexOf('right'));
    expect(new Set(names)).toEqual(new Set(['left', 'right', HELPER, RESULT]));
    expect(graph.rootNames).toEqual(new Set(['left', 'right']));
  });

  it('names the cell a Python cell reads a notebook through, and refuses an entry that reaches two', () => {
    const reader: RunCell = {
      name: 'reader',
      language: 'python',
      source: 'from typerion.milo.math import value'
    };
    const single = createDependencies();
    const graph = prepareCapturedGraph([reader], {...single, importsByCell: {reader: [PUBLIC_MODULE]}}, {});
    const doubled: RunDependencies = {
      ...single,
      importsByCell: {reader: [PUBLIC_MODULE]},
      modules: [
        ...single.modules.filter(module => module.specifier !== ENTRY),
        {
          specifier: ENTRY,
          javascript: `export * from '${RESULT}';\nexport * from '${HELPER}';`,
          imports: [RESULT, HELPER]
        }
      ]
    };

    expect(graph.importByInput.get('reader')).toEqual(new Map([[RESULT, PUBLIC_MODULE]]));
    expect(() => prepareCapturedGraph([reader], doubled, {})).toThrow(
      `Captured import ${PUBLIC_MODULE} of reader reaches more than one cell.`
    );
  });

  it("runs an imported notebook's Python and R cells with that notebook's own packages and pins", () => {
    const trend = `${OWNER}/trend`;
    const plot = `${OWNER}/plot`;
    const pythonPackages = {wheels: [], modules: [{module: 'six', packageName: 'six'}], pyodide: []};
    const cranPins = {glue: {version: '1.8.0'}};
    const graph = prepareCapturedGraph(
      [{name: 'reader', javascript: `import {ok, greeting} from '${PUBLIC_MODULE}';`}],
      {
        imports: {[PUBLIC_MODULE]: ENTRY},
        importsByCell: {reader: [PUBLIC_MODULE]},
        modules: [
          {
            specifier: ENTRY,
            javascript: `export * from '${trend}';\nexport * from '${plot}';`,
            imports: [trend, plot]
          }
        ],
        notebooks: [
          {
            specifier: PUBLIC_MODULE,
            sha256: HASH,
            entryModule: ENTRY,
            cells: [
              {module: trend, cell: {name: 'fit'}, language: 'python', source: 'import six', imports: []},
              {module: plot, cell: {name: 'plot'}, language: 'r', source: 'library(glue)', imports: []}
            ],
            imports: {},
            moduleUrlByPackage: {},
            pythonPackages,
            cranPins
          }
        ]
      },
      {}
    );
    const byName = new Map(graph.cells.map(cell => [cell.name, cell]));

    expect(byName.get(trend)).toMatchObject({language: 'python', packages: pythonPackages});
    expect(byName.get(plot)).toMatchObject({language: 'r', packages: cranPins});
  });

  it('preserves authored root order for independent same-realm bodies', () => {
    const roots: readonly RunCell[] = [
      {name: 'first', javascript: 'globalThis.order = 1;'},
      {name: 'second', javascript: 'export const observed = globalThis.order;'}
    ];
    const graph = prepareCapturedGraph(
      roots,
      {
        imports: {},
        importsByCell: {first: [], second: []},
        modules: [],
        notebooks: []
      },
      {}
    );

    expect(graph.cells.map(cell => cell.name)).toEqual(['first', 'second']);
  });

  it('retains a shared publication until its last root is dropped', () => {
    const initial = prepareCapturedGraph(ROOTS, createDependencies(), {});
    const retained = retainCapturedGraph(initial, new Set(['right']));

    expect(retained.names).toEqual(new Set(['right', HELPER, RESULT]));
    expect(retained.inputsByCell.get('right')).toEqual([RESULT]);
    expect(Object.keys(retained.dependencies.importsByCell)).toEqual(['right']);
    expect(retained.dependencies.notebooks.map(notebook => notebook.entryModule)).toEqual([ENTRY]);

    const empty = retainCapturedGraph(retained, new Set());
    expect(empty.names).toEqual(new Set());
    expect(empty.dependencies.modules).toEqual([]);
    expect(empty.dependencies.notebooks).toEqual([]);
    expect(empty.dependencies.imports).toEqual({});
  });

  it('does not resurrect a dropped root through another root input', () => {
    const dependencies = createDependencies();
    const roots: readonly RunCell[] = [
      ROOTS[0]!,
      {name: 'right', javascript: "import {answer} from 'cell:left'; export const next = answer + 1;"}
    ];
    const graph = prepareCapturedGraph(
      roots,
      {
        ...dependencies,
        importsByCell: {left: [PUBLIC_MODULE], right: ['cell:left']}
      },
      {}
    );
    const retained = retainCapturedGraph(graph, new Set(['right']));

    expect(retained.names).toEqual(new Set(['right']));
    expect(retained.dependencies.modules).toEqual([]);
    expect(retained.inputsByCell.get('right')).toEqual([]);
  });

  it.each([HELPER, ENTRY])(
    'refuses a direct private module import outside the consuming owner: %s',
    module => {
      const dependencies = createDependencies();
      const roots: readonly RunCell[] = [
        {name: 'left', javascript: `import {value} from '${module}'; export {value};`},
        ROOTS[1]!
      ];
      expect(() =>
        prepareCapturedGraph(
          roots,
          {
            ...dependencies,
            importsByCell: {left: [module], right: [PUBLIC_MODULE]}
          },
          {}
        )
      ).toThrow(/ownership/);
    }
  );

  it('refuses cyclic prerequisites before a body can be admitted', () => {
    const dependencies = createDependencies();
    expect(() =>
      prepareCapturedGraph(
        ROOTS,
        {
          ...dependencies,
          modules: dependencies.modules.map(module =>
            module.specifier === HELPER
              ? {...module, javascript: `import {value} from '${RESULT}'; export {value};`, imports: [RESULT]}
              : module
          )
        },
        {}
      )
    ).toThrow(/cycle/);
  });

  it('keeps an owner SDK alias contextual rather than scheduling it as a cell', () => {
    const dependencies = createDependencies();
    const notebook = dependencies.notebooks[0]!;
    const graph = prepareCapturedGraph(
      ROOTS,
      {
        ...dependencies,
        modules: [
          ...dependencies.modules.map(module =>
            module.specifier === RESULT
              ? {
                  ...module,
                  javascript: `import {value} from '${HELPER}'; import {useValue} from '${SDK}'; export {value, useValue};`,
                  imports: [HELPER, SDK]
                }
              : module
          ),
          {specifier: SDK, javascript: "export * from 'typerion:react';", imports: ['typerion:react']}
        ],
        notebooks: [{...notebook, moduleByBuiltIn: {'typerion:react': SDK}}]
      },
      {}
    );

    expect(graph.inputsByCell.get(RESULT)).toEqual([HELPER]);
    expect(graph.names.has(SDK)).toBe(false);
    expect(graph.contextByCell.get(RESULT)?.builtInByModule.get(SDK)).toBe('typerion:react');
    expect(graph.dependencies.modules.map(module => module.specifier)).toContain(SDK);
  });

  it('keeps the imported owner package context separate from the root context', () => {
    const dependencies = createDependencies();
    const notebook = dependencies.notebooks[0]!;
    const graph = prepareCapturedGraph(
      ROOTS,
      {
        ...dependencies,
        notebooks: [{...notebook, moduleUrlByPackage: {react: 'https://esm.sh/react@18.3.1'}}]
      },
      {react: 'https://esm.sh/react@19.2.0'}
    );

    expect(graph.contextByCell.get('left')?.moduleUrlByPackage.get('react')).toBe(
      'https://esm.sh/react@19.2.0'
    );
    expect(graph.contextByCell.get(RESULT)?.moduleUrlByPackage.get('react')).toBe(
      'https://esm.sh/react@18.3.1'
    );
  });
});

/*
 * Helpers.
 */

function createDependencies(): RunDependencies {
  return {
    imports: {[PUBLIC_MODULE]: ENTRY},
    importsByCell: {left: [PUBLIC_MODULE], right: [PUBLIC_MODULE]},
    modules: [
      {specifier: HELPER, javascript: 'export const value = 42;', imports: []},
      {specifier: RESULT, javascript: `import {value} from '${HELPER}'; export {value};`, imports: [HELPER]},
      {specifier: ENTRY, javascript: `export * from '${RESULT}';`, imports: [RESULT]}
    ],
    notebooks: [
      {
        specifier: PUBLIC_MODULE,
        sha256: HASH,
        entryModule: ENTRY,
        cells: [
          {module: HELPER, cell: {name: 'helper'}},
          {module: RESULT, cell: {name: 'result'}}
        ],
        imports: {},
        moduleUrlByPackage: {}
      }
    ]
  };
}
