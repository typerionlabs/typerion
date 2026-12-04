import {describe, expect, it} from 'vite-plus/test';

import {computeLuaCrossTypeStub} from '#/luaChecker/luaCrossTypes.ts';

const readNothing = () => undefined;

describe('computeLuaCrossTypeStub', () => {
  it('maps data, nullable values, arrays and records to LuaCATS', () => {
    const {source, code} = computeLuaCrossTypeStub(
      [
        'interface Reading { city: string; note?: string; }',
        'export declare const count: number;',
        'export declare const rows: Reading[];',
        'export declare const maybe: boolean | null;',
        'export declare const samples: (number | null)[];',
        'export declare const date: Date;',
        'export declare const day: Date & Readonly<{__typerionCalendarDate: true}>;',
        'export declare const clock: Readonly<{__typerionTime: string}>;',
        'export declare const bytes: Uint8Array;',
        'export declare function calculate(): number;'
      ].join('\n'),
      readNothing
    );
    expect(source).toContain('---@type number\nlocal export_0');
    expect(source).toContain('["city"]: string');
    expect(source).toContain('["note"]?: string|nil');
    expect(source).toContain('---@type boolean|nil');
    expect(source).toContain('(number|LuaArrayNull)[]');
    expect(source).toContain('---@type TyperionValueDate');
    expect(source).toContain('---@type LuaCalendarDate');
    expect(source).toContain('{["__typerionTime"]: string}');
    expect(source).toContain('---@type TyperionValueBytes');
    expect(source).not.toContain('["calculate"]');
    expect(code).toEqual(['calculate']);
  });

  it('resolves re-exports and quoted record keys', () => {
    const declarations = new Map([
      ['cell:source', 'export declare const reading: {"pass-band": string; "🌙": number};']
    ]);
    const {source} = computeLuaCrossTypeStub("export {reading as latest} from 'cell:source';", specifier =>
      declarations.get(specifier)
    );
    expect(source).toContain('["pass-band"]: string');
    expect(source).toContain('["🌙"]: number');
    expect(source).toContain('["latest"] = export_0');
  });

  it('keeps exports that are not Python identifiers', () => {
    const {source} = computeLuaCrossTypeStub(
      [
        'declare const first: number;',
        'declare const second: string;',
        'export {first as class, second as "pass-band"};'
      ].join('\n'),
      readNothing
    );
    expect(source).toContain('["class"] = export_0');
    expect(source).toContain('["pass-band"] = export_1');
  });

  it('maps browser files and nulls to their Lua wrapper identities', () => {
    const {source} = computeLuaCrossTypeStub('export declare const file: File | null;', readNothing);
    expect(source).toContain('TyperionFile|nil');
    const shadowed = computeLuaCrossTypeStub(
      'declare class File {}\nexport declare const file: File;',
      readNothing
    );
    expect(shadowed.source).not.toContain('TyperionFile');
  });

  it('maps maps and sets to their Lua projections and breaks recursive types', () => {
    const {source} = computeLuaCrossTypeStub(
      [
        'type Tree = Tree[];',
        'export declare const byName: Map<string, number>;',
        'export declare const names: Set<string>;',
        'export declare const tree: Tree;'
      ].join('\n'),
      readNothing
    );
    expect(source).toContain('table<string, number>');
    expect(source).toContain('(string)[]');
    expect(source).toContain('(any)[]');
  });
});
