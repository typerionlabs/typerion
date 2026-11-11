import {listTypeScriptImports} from '@typerionlabs/format/cells';
import {describe, expect, test} from 'vite-plus/test';

import {prepareCapturedGraph} from '#/lib/capturedGraph.ts';
import {createCapturedModules} from '#/sandbox/capturedModules.ts';
import {importModule} from '#/sandbox/moduleLoad.ts';
import type {RunDependencies} from '#/schemas/capturedGraph.ts';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const PUBLIC_A = 'typerion:milo/first';
const PUBLIC_B = 'typerion:milo/second';
const OUTER = 'typerion:milo/outer';
const LEAF_A = `typerion:_/${HASH_A}/milo/first/same`;
const LEAF_B = `typerion:_/${HASH_B}/milo/second/same`;
const ENTRY_A = `typerion:_/${HASH_A}/milo/first/_exports`;
const ENTRY_B = `typerion:_/${HASH_B}/milo/second/_exports`;
const WRAPPER = 'typerion:_/outer';

const DEPENDENCIES: RunDependencies = {
  imports: {[PUBLIC_A]: ENTRY_A, [PUBLIC_B]: ENTRY_B, [OUTER]: WRAPPER},
  importsByCell: {root: [OUTER, PUBLIC_B]},
  modules: [
    {specifier: LEAF_A, javascript: 'export function value() { return 1; }', imports: []},
    {specifier: LEAF_B, javascript: 'export function value() { return 2; }', imports: []},
    {specifier: ENTRY_A, javascript: "export {value} from 'cell:same';", imports: ['cell:same']},
    {specifier: ENTRY_B, javascript: "export {value} from 'cell:same';", imports: ['cell:same']},
    {specifier: WRAPPER, javascript: `export {value} from '${PUBLIC_A}';`, imports: [PUBLIC_A]}
  ],
  notebooks: [
    {
      specifier: PUBLIC_A,
      sha256: HASH_A,
      entryModule: ENTRY_A,
      cells: [{module: LEAF_A, cell: {name: 'same'}}],
      imports: {},
      moduleUrlByPackage: {}
    },
    {
      specifier: PUBLIC_B,
      sha256: HASH_B,
      entryModule: ENTRY_B,
      cells: [{module: LEAF_B, cell: {name: 'same'}}],
      imports: {},
      moduleUrlByPackage: {}
    }
  ]
};

describe('captured auxiliary modules', () => {
  test('shares a function through repeated and transitive forwarding', async () => {
    const fixture = createFixture();
    try {
      const leaf = await load(fixture.cells.get(LEAF_A)!);
      const first = await load(fixture.modules.readModuleUrl(WRAPPER));
      const repeated = await load(fixture.modules.readModuleUrl(WRAPPER));
      const inner = await load(fixture.modules.readModuleUrl(ENTRY_A));

      expect(first.value).toBe(leaf.value);
      expect(repeated.value).toBe(first.value);
      expect(inner.value).toBe(first.value);
    } finally {
      fixture.dispose();
    }
  });

  test('relinks dependents after a cell changes without changing an earlier namespace', async () => {
    const fixture = createFixture();
    try {
      const previous = await load(fixture.modules.readModuleUrl(WRAPPER));
      fixture.replaceLeaf(LEAF_A, 'export function value() { return 3; }');
      fixture.modules.invalidate(LEAF_A);
      const next = await load(fixture.modules.readModuleUrl(WRAPPER));

      expect(previous.value()).toBe(1);
      expect(next.value()).toBe(3);
      expect(next.value).not.toBe(previous.value);
    } finally {
      fixture.dispose();
    }
  });

  test('resolves the same cell name independently in each owner', async () => {
    const fixture = createFixture();
    try {
      const first = await load(fixture.modules.readModuleUrl(WRAPPER));
      const second = await load(fixture.modules.readModuleUrl(ENTRY_B));

      expect(first.value()).toBe(1);
      expect(second.value()).toBe(2);
      expect(first.value).not.toBe(second.value);
    } finally {
      fixture.dispose();
    }
  });
});

function createFixture() {
  const graph = prepareCapturedGraph(
    [{name: 'root', javascript: `import '${OUTER}'; import '${PUBLIC_B}';`}],
    DEPENDENCIES,
    {}
  );
  const imports = new Map(
    DEPENDENCIES.modules.map(module => {
      const parsed = listTypeScriptImports(module.javascript);
      if (parsed === undefined) {
        throw new Error(`Could not parse ${module.specifier}`);
      }
      return [module.specifier, parsed] as const;
    })
  );
  const cellUrls = new Set<string>();
  const cells = new Map<string, string>();
  function replaceLeaf(name: string, source: string): void {
    const url = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
    cellUrls.add(url);
    cells.set(name, url);
  }
  replaceLeaf(LEAF_A, 'export function value() { return 1; }');
  replaceLeaf(LEAF_B, 'export function value() { return 2; }');
  const modules = createCapturedModules(graph, cells, imports, {
    create: source => URL.createObjectURL(new Blob([source], {type: 'text/javascript'})),
    revoke: url => URL.revokeObjectURL(url)
  });
  return {
    modules,
    cells,
    replaceLeaf,
    dispose: () => {
      modules.dispose();
      for (const url of cellUrls) {
        URL.revokeObjectURL(url);
      }
    }
  };
}

async function load(url: string): Promise<{readonly value: () => number}> {
  return (await importModule(url, {fetched: Promise.resolve(), onStall: () => undefined})) as {
    readonly value: () => number;
  };
}
