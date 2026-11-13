import {listTypeScriptImports} from '@typerionlabs/format/cells';
import {describe, expect, test} from 'vite-plus/test';

import {
  computeForwardingModuleSource,
  computeSharedValuesModuleSource,
  RUNTIME_BRIDGE_KEY
} from '#/sandbox/cellModules.ts';

/*
 * Constants.
 */

const MODULE_URL_BY_PACKAGE: ReadonlyMap<string, string> = new Map();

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
