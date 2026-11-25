import {describe, expect, it} from 'vite-plus/test';

import {readEmittedModule} from '#/emittedJavaScript.ts';

/*
 * Tests.
 */

describe('readEmittedModule', () => {
  it('lists every name a module exports, through destructuring and renames', () => {
    const javascript = [
      'export const {a, b: [c, ...d]} = source;',
      'export function f() {}',
      'const g = 1;',
      'export {g as h};',
      "export * as all from 'cell:other';"
    ].join('\n');
    expect(readEmittedModule(javascript)?.exportNames).toEqual(['a', 'c', 'd', 'f', 'h', 'all']);
  });

  it('lists static and dynamic imports in source order', () => {
    const javascript =
      "const later = await import('cell:b');\nimport {a} from 'cell:a';\nexport {c} from 'cell:c';";
    expect(readEmittedModule(javascript)?.importSpecifiers).toEqual(['cell:b', 'cell:a', 'cell:c']);
  });

  it('reads literal dynamic templates without treating computed templates or template text as imports', () => {
    const javascript = [
      'export const plain = () => import(`typerion:constants/physics`);',
      'export const escaped = () => import(`typerion:phys\\u0069cs/types`);',
      'export const computed = name => import(`typerion:physics/${name}`);',
      'export const text = `import("typerion:physics/lookalike")`;'
    ].join('\n');

    expect(readEmittedModule(javascript)?.importSpecifiers).toEqual([
      'typerion:constants/physics',
      'typerion:physics/types'
    ]);
  });

  it("finds a name with the loop guard's prefix, which could turn the guard off", () => {
    expect(readEmittedModule('const __typerionLoopCheck = () => {};')?.usesReservedName).toBe(true);
    expect(readEmittedModule('const typerionLoopCheck = () => {};')?.usesReservedName).toBe(false);
  });
});
