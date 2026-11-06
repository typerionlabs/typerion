import {readFileSync} from 'node:fs';

import {describe, expect, it} from 'vite-plus/test';

import {BUILT_IN_MODULE_TYPES, listBuiltInExports} from '#/builtInModules.ts';
import {createCdnClient} from '#/cdnClient.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import type {FakeResponse} from '#/fakeFetch.fixture.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';
import {createTypeAcquisition} from '#/typeAcquisition.ts';

/*
 * Constants.
 */

const ROOT = '/modules';

const DECLARATIONS_PATH = `${ROOT}/built-in-modules.d.ts`;

const SOURCE_PATH = `${ROOT}/cell.tsx`;

const ESM_SH_RESPONSES = JSON.parse(
  readFileSync(new URL('../fixtures/esm-sh.responses.json', import.meta.url), 'utf8')
) as Readonly<Record<string, FakeResponse>>;

/*
 * Tests.
 */

describe('BUILT_IN_MODULE_TYPES', () => {
  it('infers signal values and accepts React nodes without admitting arbitrary objects', async () => {
    const acquisition = createTypeAcquisition(createCdnClient(createFakeFetch(ESM_SH_RESPONSES)));
    await acquisition.acquire(['react', 'react/jsx-runtime']);
    const paths = Object.fromEntries(
      [...acquisition.getPackages()].flatMap(([specifier, {typesPath}]) =>
        typesPath === undefined ? [] : [[specifier, [typesPath]]]
      )
    );
    const tsconfig = JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'es2022',
        module: 'esnext',
        moduleResolution: 'bundler',
        jsx: 'react-jsx',
        lib: ['es2023', 'dom', 'dom.iterable'],
        types: [],
        skipLibCheck: false,
        paths
      },
      include: ['built-in-modules.d.ts', 'cell.tsx']
    });
    const checker = await loadTsrsChecker(readFileSync(new URL('./vendor/tsrs/tsrs.wasm', import.meta.url)));
    const session = checker.startSession(ROOT, {
      ...Object.fromEntries(acquisition.getFiles()),
      [`${ROOT}/tsconfig.json`]: tsconfig
    });
    session.open(DECLARATIONS_PATH, BUILT_IN_MODULE_TYPES);
    session.open(
      SOURCE_PATH,
      [
        "import {signal} from 'typerion:signal';",
        "import {mount, useSignal} from 'typerion:react';",
        'const count: number = useSignal(signal(1));',
        "const state = useSignal(signal({label: 'Ready', count: 1}));",
        'const label: string = state.label;',
        "const choice: 'ready' | 'waiting' = useSignal<'ready' | 'waiting'>(signal('ready'));",
        'mount(<div>{count}</div>);',
        "mount(['ready', count, 1n, true, null, undefined]);",
        "mount(Promise.resolve('ready'));",
        '// @ts-expect-error Signal values retain their inferred type',
        'const wrong: string = useSignal(signal(1));',
        '// @ts-expect-error A hook needs a signal',
        'useSignal(1);',
        '// @ts-expect-error An arbitrary object is not a React node',
        "mount({label: 'not a node'});"
      ].join('\n')
    );
    const {diagnostics} = await session.check([DECLARATIONS_PATH, SOURCE_PATH]);
    session.dispose();
    expect(diagnostics.map(diagnostic => diagnostic.text)).toEqual([]);
  });
});

describe('listBuiltInExports', () => {
  it('lists each value a module exports once, and no type', () => {
    const exports = listBuiltInExports();

    expect(exports['typerion:signal']).toEqual(['signal', 'computed', 'effect', 'untrack']);
    expect(exports['typerion:input']).toContain('slider');
    expect(exports['typerion:input']?.filter(name => name === 'slider')).toHaveLength(1);
    expect(exports['typerion:view']).toContain('INKS');
    expect(exports['typerion:react']).toEqual(['useSignal', 'mount']);
    expect(Object.values(exports).flat()).not.toContain('Signal');
  });
});
