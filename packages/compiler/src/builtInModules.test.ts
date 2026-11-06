import {readFileSync} from 'node:fs';

import {describe, expect, it} from 'vite-plus/test';

import {BUILT_IN_MODULE_TYPES, listBuiltInExports} from '#/builtInModules.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';

/*
 * Constants.
 */

const ROOT = '/modules';

const DECLARATIONS_PATH = `${ROOT}/built-in-modules.d.ts`;

/** A notebook's program skips declaration files, so this one checks them, the built-ins among them. */
const TSCONFIG = JSON.stringify({
  compilerOptions: {strict: true, lib: ['es2023', 'dom', 'dom.iterable'], types: [], skipLibCheck: false},
  include: ['built-in-modules.d.ts']
});

/*
 * Tests.
 */

describe('BUILT_IN_MODULE_TYPES', () => {
  it('checks clean', async () => {
    const checker = await loadTsrsChecker(readFileSync(new URL('./vendor/tsrs/tsrs.wasm', import.meta.url)));
    const session = checker.startSession(ROOT, {[`${ROOT}/tsconfig.json`]: TSCONFIG});
    session.open(DECLARATIONS_PATH, BUILT_IN_MODULE_TYPES);
    const {diagnostics} = await session.check([DECLARATIONS_PATH]);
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
    expect(Object.values(exports).flat()).not.toContain('Signal');
  });
});
