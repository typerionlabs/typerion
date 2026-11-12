import {listTypeScriptImports} from '@typerionlabs/format/cells';
import {describe, expect, test} from 'vite-plus/test';

import {
  computeCellModuleSource,
  computeForwardingModuleSource,
  computeSharedValuesModuleSource,
  listCellImports,
  listCellPackages,
  planRerun,
  RUNTIME_BRIDGE_KEY
} from '#/sandbox/cellModules.ts';

/*
 * Constants.
 */

const BODY_PRELUDE_URL = 'blob:body';

const PRELUDE_URL_BY_MODULE: ReadonlyMap<string, string> = new Map([
  ['typerion:signal', 'blob:signal'],
  ['typerion:input', 'blob:input']
]);

const MODULE_URL_BY_CELL: ReadonlyMap<string, string> = new Map([
  ['circle', 'blob:circle'],
  ['config', 'blob:config']
]);

const MODULE_URL_BY_PACKAGE: ReadonlyMap<string, string> = new Map([
  ['clsx', 'https://esm.sh/clsx@2.1.1?target=es2022'],
  ['react/jsx-runtime', 'https://esm.sh/react@19.3.1/jsx-runtime?target=es2022']
]);

/*
 * Tests.
 */

describe('computeSharedValuesModuleSource', () => {
  test('exports each shared name as itself, so no name runs as code', async () => {
    const hostile = 'x};globalThis.pwned=1;export {$0 as y';
    Object.defineProperty(globalThis, RUNTIME_BRIDGE_KEY, {
      configurable: true,
      value: {readSharedValues: () => ({total: 3, [hostile]: 4})}
    });
    const url = URL.createObjectURL(
      new Blob([computeSharedValuesModuleSource('totals', ['total', hostile])], {type: 'text/javascript'})
    );

    const namespace = (await import(/* @vite-ignore */ url)) as Readonly<Record<string, unknown>>;

    expect({...namespace}).toEqual({total: 3, [hostile]: 4});
    expect('pwned' in globalThis).toBe(false);
    URL.revokeObjectURL(url);
    Reflect.deleteProperty(globalThis, RUNTIME_BRIDGE_KEY);
  });
});

describe('computeCellModuleSource', () => {
  test('points each import at what the runtime holds, each built-in module at its own, and leaves strings and lines alone', () => {
    const javascript = [
      "import {radius} from 'cell:circle';",
      "import {signal} from 'typerion:signal';",
      "import {slider} from 'typerion:input';",
      "import {clsx} from 'clsx';",
      'const text = "import \'cell:circle\'";',
      "export const config = await import('cell:config');"
    ].join('\n');

    expect(compute(javascript)).toBe(
      [
        'import {radius} from "blob:circle";',
        'import {signal} from "blob:signal";',
        'import {slider} from "blob:input";',
        'import {clsx} from "https://esm.sh/clsx@2.1.1?target=es2022";',
        'const text = "import \'cell:circle\'";',
        'export const config = await import("blob:config");',
        'import {console} from "blob:body";',
        '//# sourceURL=cell:area'
      ].join('\n')
    );
  });

  test.each([
    ["import {view} from 'typerion:view';", "`typerion:view` isn't in this runtime yet"],
    ["import _ from 'lodash';", '`lodash` has no pinned version in this run'],
    ["import {x} from 'cell:missing';", "`cell:missing` hasn't run"]
  ])('says why it can not resolve %s', (javascript, message) => {
    expect(() => compute(javascript)).toThrow(message);
  });
});

describe('captured module imports', () => {
  test('resolves owner aliases while SDK preludes take precedence', () => {
    const javascript = [
      "import {a} from 'typerion:@team/public';",
      "import {b} from 'typerion:owner/private';",
      "import {signal} from 'typerion:signal';",
      "import {input} from 'typerion:owner/sdk-input';",
      "export {a as again} from 'typerion:@team/public';",
      "export const lazy = () => import('typerion:owner/private');",
      "// import 'typerion:@team/public';",
      'export const text = "import \'typerion:owner/private\'";'
    ].join('\n');
    const imports = listTypeScriptImports(javascript);
    if (imports === undefined) {
      throw new Error('Could not parse test imports');
    }
    const rewritten = computeCellModuleSource({
      cellName: 'owner',
      javascript,
      imports,
      bodyPreludeUrl: BODY_PRELUDE_URL,
      preludeUrlByModule: new Map([
        ...PRELUDE_URL_BY_MODULE,
        ['typerion:owner/sdk-input', 'blob:context-input']
      ]),
      moduleUrlByCell: MODULE_URL_BY_CELL,
      moduleUrlByImport: new Map([
        ['typerion:@team/public', 'blob:public'],
        ['typerion:owner/private', 'blob:private'],
        ['typerion:signal', 'blob:wrong-signal'],
        ['typerion:owner/sdk-input', 'blob:wrong-input']
      ]),
      moduleUrlByPackage: MODULE_URL_BY_PACKAGE,
      bindings: ['console']
    });

    expect(listTypeScriptImports(rewritten)?.map(entry => entry.specifier)).toEqual([
      'blob:public',
      'blob:private',
      'blob:signal',
      'blob:context-input',
      'blob:public',
      'blob:private',
      BODY_PRELUDE_URL
    ]);
    expect(rewritten).toContain("// import 'typerion:@team/public';");
    expect(rewritten).toContain('export const text = "import \'typerion:owner/private\'";');
  });

  test('forwarding preserves live exports without introducing a cell prelude', async () => {
    const targetUrl = URL.createObjectURL(
      new Blob(['export let value = 1; export function increment() { value++; }'], {
        type: 'text/javascript'
      })
    );
    const javascript = "export {value, increment} from 'typerion:owner/private';";
    const imports = listTypeScriptImports(javascript);
    if (imports === undefined) {
      throw new Error('Could not parse test imports');
    }
    const source = computeForwardingModuleSource({
      moduleName: 'captured:exports',
      javascript,
      imports,
      moduleUrlByImport: new Map([['typerion:owner/private', targetUrl]]),
      moduleUrlByPackage: MODULE_URL_BY_PACKAGE
    });
    const url = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
    try {
      expect(listTypeScriptImports(source)?.map(entry => entry.specifier)).toEqual([targetUrl]);
      const namespace = (await import(/* @vite-ignore */ url)) as {
        readonly value: number;
        readonly increment: () => void;
      };
      expect(namespace.value).toBe(1);
      namespace.increment();
      expect(namespace.value).toBe(2);
    } finally {
      URL.revokeObjectURL(url);
      URL.revokeObjectURL(targetUrl);
    }
  });
});

describe('listCellPackages', () => {
  test('names each package once, by its name without a subpath', () => {
    const javascript =
      "import {a} from 'cell:config';\nimport {jsx} from 'react/jsx-runtime';\nimport {b} from '@scope/pkg/sub';\nimport React from 'react';\nimport 'typerion:signal';";

    expect(listCellPackages(javascript)).toEqual(['react', '@scope/pkg']);
  });
});

describe('listCellImports', () => {
  test('lists each imported cell once, in source order', () => {
    const javascript =
      "import {a} from 'cell:config';\nimport 'typerion:signal';\nimport {b} from 'cell:circle';\nexport {c} from 'cell:config';";

    expect(listCellImports(javascript)).toEqual(['config', 'circle']);
  });
});

describe('planRerun', () => {
  const cells = [
    {name: 'source', cellImports: []},
    {name: 'doubled', cellImports: ['source']},
    {name: 'quadrupled', cellImports: ['doubled']},
    {name: 'unrelated', cellImports: ['source']},
    {name: 'unread', cellImports: undefined}
  ];

  test('follows a change down through every cell that imports a changed one, and no further', () => {
    const plan = planRerun(cells, new Map([['doubled', 'change']]), () => true);

    expect([[...plan.toRun], [...plan.stale]]).toEqual([['doubled', 'quadrupled'], []]);
  });

  test('leaves a cell off screen that a tick reached stale, with what imports it', () => {
    const plan = planRerun(cells, new Map([['source', 'tick']]), cellName => cellName === 'doubled');

    expect([[...plan.toRun], [...plan.stale]]).toEqual([['source', 'unrelated'], ['doubled']]);
  });
});

/*
 * Helpers.
 */

function compute(javascript: string): string {
  return computeCellModuleSource({
    cellName: 'area',
    javascript,
    bodyPreludeUrl: BODY_PRELUDE_URL,
    preludeUrlByModule: PRELUDE_URL_BY_MODULE,
    moduleUrlByCell: MODULE_URL_BY_CELL,
    moduleUrlByPackage: MODULE_URL_BY_PACKAGE,
    bindings: ['console']
  });
}
