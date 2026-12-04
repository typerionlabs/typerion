import * as v from 'valibot';
import {describe, expect, expectTypeOf, test} from 'vite-plus/test';

import type {ReaderImports} from '#/schemas/capturedGraph.ts';
import {
  capturedGraphSchema,
  hostMessageSchema,
  MAX_DROP_CELLS,
  readerImportsSchema,
  RUNTIME_CHANNEL
} from '#/schemas/messages.ts';

/*
 * Types.
 */

type OwnedCell<Graph extends ReaderImports> = Graph['notebooks'][number]['cells'][number]['cell'];

/*
 * Constants.
 */

const graph = {
  imports: {'typerion:milo/library': 'entry'},
  importsByCell: {root: ['typerion:milo/library']},
  modules: [
    {specifier: 'entry', javascript: "export * from 'private';", imports: ['private']},
    {specifier: 'private', javascript: 'export const value = 1;', imports: []},
    {specifier: 'binding', javascript: 'export {};', imports: []}
  ],
  notebooks: [
    {
      specifier: 'typerion:milo/library',
      sha256: 'a'.repeat(64),
      entryModule: 'entry',
      cells: [{module: 'private', cell: {name: 'result'}}],
      imports: {},
      moduleUrlByPackage: {},
      moduleByBuiltIn: {'typerion:react': 'binding'}
    }
  ]
};

const run = {
  channel: RUNTIME_CHANNEL,
  type: 'run',
  runId: 0,
  cells: [{name: 'root', javascript: "import 'typerion:milo/library';"}],
  cellGenerations: [
    {name: 'root', generation: 0},
    {name: 'private', generation: 1}
  ],
  files: {},
  moduleUrlByPackage: {},
  dependencies: graph
};

/*
 * Tests.
 */

describe('captured graph admission', () => {
  test('requires unique owners, actual modules and public alias targets', () => {
    expect(v.is(capturedGraphSchema, graph)).toBe(true);
    expect(v.is(capturedGraphSchema, {...graph, imports: {'typerion:milo/library': 'private'}})).toBe(false);
    expect(v.is(capturedGraphSchema, {...graph, imports: {'typerion:milo/library': 'missing'}})).toBe(false);
    expect(v.is(capturedGraphSchema, {...graph, modules: [...graph.modules, graph.modules[0]]})).toBe(false);
    expect(v.is(capturedGraphSchema, {...graph, notebooks: [...graph.notebooks, graph.notebooks[0]]})).toBe(
      false
    );
    expect(
      v.is(capturedGraphSchema, {
        ...graph,
        notebooks: [{...graph.notebooks[0], moduleByBuiltIn: {'typerion:react': 'private'}}]
      })
    ).toBe(false);
    expect(v.is(capturedGraphSchema, {...graph, notebooks: [{...graph.notebooks[0], extra: true}]})).toBe(
      false
    );
  });

  test('takes restored controls on an owned cell in a run, and refuses them in a stored reader build', () => {
    const restored = {
      ...graph,
      notebooks: [
        {
          ...graph.notebooks[0],
          cells: [{module: 'private', cell: {name: 'result', restoreControls: []}}]
        }
      ]
    };

    expect(v.is(hostMessageSchema, {...run, dependencies: restored})).toBe(true);
    expect(v.is(readerImportsSchema, graph)).toBe(true);
    expect(v.is(readerImportsSchema, restored)).toBe(false);
    expectTypeOf(v.parse(readerImportsSchema, graph)).toExtend<ReaderImports>();
    expectTypeOf<OwnedCell<v.InferOutput<typeof readerImportsSchema>>>().not.toHaveProperty(
      'restoreControls'
    );
    expectTypeOf<OwnedCell<v.InferOutput<typeof capturedGraphSchema>>>().toHaveProperty('restoreControls');
  });

  test("an imported notebook's native cell carries its source and imports, and nothing else", () => {
    const owner = graph.notebooks[0];
    const native = {
      module: `typerion:_/${'a'.repeat(64)}/milo/library/fits`,
      cell: {name: 'fits'},
      language: 'python',
      source: 'peak = 1\n__all__ = ["peak"]\n',
      imports: ['cell:result']
    };
    const withCells = (...cells: readonly unknown[]) => ({
      ...graph,
      notebooks: [{...owner, cells: [...owner.cells, ...cells]}]
    });

    expect(v.is(hostMessageSchema, run)).toBe(true);
    expect(v.is(capturedGraphSchema, withCells(native))).toBe(true);
    expect(v.is(capturedGraphSchema, withCells({...native, language: 'r', imports: []}))).toBe(true);
    expect(v.is(capturedGraphSchema, withCells({...native, language: 'lua', imports: []}))).toBe(true);
    const {source: _source, ...withoutSource} = native;
    expect(v.is(capturedGraphSchema, withCells(withoutSource))).toBe(false);
    expect(v.is(capturedGraphSchema, withCells({...owner.cells[0], source: 'x'}))).toBe(false);
    const {imports: _imports, ...withoutImports} = native;
    expect(v.is(capturedGraphSchema, withCells(withoutImports))).toBe(false);
    expect(v.is(capturedGraphSchema, withCells({...native, imports: ['cell:missing']}))).toBe(false);
    expect(v.is(capturedGraphSchema, withCells({...native, imports: ['typerion:milo/absent']}))).toBe(false);
    expect(v.is(capturedGraphSchema, withCells({...native, module: 'private'}))).toBe(false);
    expect(v.is(capturedGraphSchema, withCells({...native, module: 'fits'}))).toBe(false);
    expect(
      v.is(
        capturedGraphSchema,
        withCells({...native, module: `typerion:_/${'c'.repeat(64)}/milo/library/fits`})
      )
    ).toBe(false);
    expect(
      v.is(capturedGraphSchema, {
        ...withCells(native),
        modules: [...graph.modules, {specifier: native.module, javascript: '', imports: []}]
      })
    ).toBe(false);
    expect(v.is(readerImportsSchema, withCells(native))).toBe(true);
    expect(v.is(readerImportsSchema, withCells({...native, cell: {name: 'fits', restoreControls: []}}))).toBe(
      false
    );
    expectTypeOf<
      Extract<ReaderImports['notebooks'][number]['cells'][number], {language: 'python' | 'r'}>['cell']
    >().not.toHaveProperty('restoreControls');
  });

  test('rejects private cross-owner access while preserving own-property keys', () => {
    const other = {
      ...graph.notebooks[0],
      specifier: 'typerion:milo/other',
      entryModule: 'other-entry',
      cells: [{module: 'other-cell', cell: {name: 'other'}}],
      moduleByBuiltIn: undefined
    };
    const modules = [
      ...graph.modules,
      {specifier: 'other-entry', javascript: '', imports: ['private']},
      {specifier: 'other-cell', javascript: '', imports: []}
    ];
    expect(v.is(capturedGraphSchema, {...graph, modules, notebooks: [...graph.notebooks, other]})).toBe(
      false
    );
    expect(v.is(capturedGraphSchema, {...graph, importsByCell: {root: ['private']}})).toBe(false);
    const own = Object.fromEntries([['__proto__', ['typerion:milo/library']]]);
    const parsed = v.parse(capturedGraphSchema, {...graph, importsByCell: own});
    expect(Object.hasOwn(parsed.importsByCell, '__proto__')).toBe(true);
    expect(
      v.is(capturedGraphSchema, {...graph, imports: Object.create({'typerion:milo/library': 'entry'})})
    ).toBe(false);
  });

  test('captures a root adjacency getter once at admission', () => {
    let reads = 0;
    const importsByCell = Object.defineProperty({}, 'root', {
      enumerable: true,
      get() {
        reads += 1;
        return ['typerion:milo/library'];
      }
    });
    const parsed = v.safeParse(capturedGraphSchema, {...graph, importsByCell});

    expect(parsed.success).toBe(true);
    expect(reads).toBe(1);
  });

  test('keeps real SDK names out of the published-notebook alias namespace', () => {
    expect(v.is(capturedGraphSchema, {...graph, imports: {'typerion:controls': 'entry'}})).toBe(false);
    expect(
      v.is(capturedGraphSchema, {
        ...graph,
        notebooks: [{...graph.notebooks[0], imports: {'typerion:react': 'entry'}}]
      })
    ).toBe(false);
  });

  test('binds generations and adjacency to real root and dependency cells only', () => {
    expect(v.is(hostMessageSchema, run)).toBe(true);
    expect(v.is(hostMessageSchema, {...run, cellGenerations: [{name: 'root', generation: 0}]})).toBe(false);
    expect(
      v.is(hostMessageSchema, {
        ...run,
        cellGenerations: [...run.cellGenerations, {name: 'entry', generation: 2}]
      })
    ).toBe(false);
    expect(v.is(hostMessageSchema, {...run, dependencies: {...graph, importsByCell: {missing: []}}})).toBe(
      false
    );
    expect(v.is(hostMessageSchema, {...run, heldCells: ['private']})).toBe(false);
    expect(v.is(hostMessageSchema, {...run, cells: [{name: 'private', javascript: ''}]})).toBe(false);
  });

  test('captured review: refuses an owner-relative import of an independent root', () => {
    const dependencies = {
      ...graph,
      importsByCell: {...graph.importsByCell, rootA: []},
      modules: graph.modules.map(module =>
        module.specifier === 'private'
          ? {
              ...module,
              javascript: "import {value} from 'cell:rootA'; export {value};",
              imports: ['cell:rootA']
            }
          : module
      )
    };
    expect(
      v.is(hostMessageSchema, {
        ...run,
        cells: [{name: 'rootA', javascript: 'export const value = 9;'}, ...run.cells],
        cellGenerations: [{name: 'rootA', generation: 2}, ...run.cellGenerations],
        dependencies
      })
    ).toBe(false);
  });

  test('captured review: refuses cell-prefixed access to another owner’s canonical body', () => {
    expect(
      v.is(hostMessageSchema, {
        ...run,
        cells: [{name: 'root', javascript: "import 'typerion:milo/library'; import 'cell:private';"}],
        dependencies: {
          ...graph,
          importsByCell: {root: ['typerion:milo/library', 'cell:private']}
        }
      })
    ).toBe(false);
  });

  test.each(['entry', 'binding', 'constant'])(
    'captured review: refuses root collision with captured module %s',
    name => {
      expect(
        v.is(hostMessageSchema, {
          ...run,
          cells: [...run.cells, {name, javascript: 'export const collision = 0;'}],
          cellGenerations: [...run.cellGenerations, {name, generation: 2}],
          dependencies: {
            ...graph,
            importsByCell: {...graph.importsByCell, [name]: []},
            modules: [
              ...graph.modules,
              {specifier: 'constant', javascript: 'export const value = 7;', imports: []}
            ]
          }
        })
      ).toBe(false);
    }
  );

  test('refuses an over-cap root adjacency before reading its values', () => {
    const importsByCell = Object.fromEntries(
      Array.from({length: MAX_DROP_CELLS + 1}, (_, index) => [String(index), []])
    );
    Object.defineProperty(importsByCell, '0', {
      enumerable: true,
      get() {
        throw new Error('Over-cap adjacency must not read a value.');
      }
    });
    expect(v.is(capturedGraphSchema, {...graph, importsByCell})).toBe(false);
  });
});
