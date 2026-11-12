import {describe, expect, it} from 'vite-plus/test';

import {computeTypeScriptStub} from '#/pythonChecker/typeScriptStubs.ts';

/*
 * Tests.
 */

describe('computeTypeScriptStub', () => {
  it.each([
    ['number', 'float'],
    ['string', 'str'],
    ['boolean', 'bool'],
    ['bigint', 'int'],
    ['null', 'None'],
    ['undefined', 'None'],
    ['void', 'None'],
    ["'low'", 'Literal["low"]'],
    ['2', 'Literal[2]'],
    ['-2', 'Literal[-2]'],
    ['2.5', 'float'],
    ['true | false', 'bool'],
    ["'low' | 'high'", 'Literal["low", "high"]'],
    ['number | undefined', 'float | None'],
    ['number[]', 'list[float]'],
    ['Array<string>', 'list[str]'],
    ['ReadonlyArray<string>', 'list[str]'],
    ['readonly string[]', 'list[str]'],
    ['[number, string]', 'list[float | str]'],
    ['{[key: string]: number}', 'dict[str, float]'],
    ['Record<string, number>', 'dict[str, float]'],
    ['Map<string, number>', 'dict[str, float]'],
    ['Set<string>', 'set[str]'],
    ['Date', 'datetime.datetime'],
    ['Uint8Array', 'bytes'],
    ['import("typerion:signal").StateSignal<number>', 'float'],
    ['Signal<number>', 'float'],
    ['Readonly<number[]>', 'list[float]'],
    ['any', 'Any'],
    ['unknown', 'Any'],
    ['never', 'Any'],
    ['Unresolved', 'Any'],
    ['{a: number} & {b: string}', 'Any']
  ])('types `%s` as `%s`', (type, python) => {
    expect(computeValueStub(type)).toContain(`value: ${python}\n`);
  });

  it('types an object, an alias and an interface as a typed dict, an optional field as NotRequired', () => {
    const {stub} = computeTypeScriptStub(
      [
        'export type Reading = {',
        '    readonly city: string;',
        '    note?: string;',
        '};',
        'interface Point {',
        '    x: number;',
        '}',
        'interface Labelled extends Point {',
        '    label: string;',
        '}',
        'export declare const readings: readonly Reading[];',
        'export declare const latest: Reading;',
        'export declare const origin: Point;',
        'export declare const labelled: Labelled;',
        'export declare const inline: {count: number};'
      ].join('\n'),
      readNothing
    );
    const lines = stub.split('\n');

    expect(stub.match(/class Reading\(TypedDict\)/g)).toHaveLength(1);
    expect(lines).toContain('    city: str');
    expect(lines).toContain('    note: NotRequired[str | None]');
    expect(lines).toContain('readings: list[Reading]');
    expect(lines).toContain('latest: Reading');
    expect(lines).toContain('class Point(TypedDict):');
    expect(lines).toContain('origin: Point');
    expect(lines).toContain('labelled: Any');
    expect(lines).toContain('class Inline(TypedDict):');
    expect(lines).toContain('    count: float');
  });

  it("writes a typed dict whose keys aren't Python names in its functional form", () => {
    expect(computeValueStub("{'pass-band': 'low'; class: number}")).toContain(
      'Value = TypedDict("Value", {"pass-band": Literal["low"], "class": float})'
    );
  });

  it('types a record keyed by string literals as a typed dict of exactly those keys', () => {
    const {stub} = computeTypeScriptStub(
      'export type Name = "Betelgeuse" | "Rigel";\nexport declare const byName: Readonly<Record<Name, number>>;\n',
      readNothing
    );

    expect(stub).toContain('ByName = TypedDict("ByName", {"Betelgeuse": float, "Rigel": float})');
    expect(stub).toContain('byName: ByName\n');
  });

  it('leaves out a function and a class, in each way declarations write them', () => {
    const {stub, code} = computeTypeScriptStub(
      [
        'export declare function scale(x: number): number;',
        'export declare class Model {',
        '    x: number;',
        '}',
        'export declare const arrow: (x: number) => number;',
        'export declare const generic: <T>(x: T) => T;',
        'export declare const alias: typeof scale;',
        'export declare const ctor: typeof Model;',
        'export declare const both: (() => number) | ((x: number) => string);',
        'export declare const callable: {(x: number): number; label: string};',
        'declare function hidden(): void;',
        'export { hidden as shown };'
      ].join('\n'),
      readNothing
    );

    expect(code).toEqual([
      'scale',
      'Model',
      'shown',
      'arrow',
      'generic',
      'alias',
      'ctor',
      'both',
      'callable'
    ]);
    expect(stub).not.toMatch(/^(scale|Model|shown|arrow|generic|alias|ctor|both|callable):/m);
  });

  it('keeps data a function sits beside, a promise and other values with no Python form, as Any', () => {
    const {stub, code} = computeTypeScriptStub(
      [
        'export declare const maybe: number | (() => number);',
        'export declare const later: Promise<number>;',
        'export declare const weak: WeakMap<object, number>;',
        'export declare const node: HTMLElement;',
        'export declare const id: symbol;',
        'export declare const byPoint: Map<{x: number}, number>;',
        'export declare const record: {f: () => number; g(): void; n: number};',
        'export declare class Model {',
        '    x: number;',
        '}',
        'export declare const model: Model;'
      ].join('\n'),
      readNothing
    );
    const lines = stub.split('\n');

    expect(code).toEqual(['Model']);
    for (const name of ['maybe', 'later', 'weak', 'node', 'id', 'byPoint', 'model']) {
      expect(lines).toContain(`${name}: Any`);
    }
    expect(lines).toContain('    f: Any');
    expect(lines).toContain('    g: Any');
    expect(lines).toContain('    n: float');
  });

  it('types a type past the depth limit, or one that refers to itself, as Any', () => {
    const nested = `${'{a: '.repeat(10)}number${'}'.repeat(10)}`;

    expect(computeValueStub(nested)).toContain('    a: Any');
    expect(
      computeTypeScriptStub('export type Tree = Tree[];\nexport declare const value: Tree;\n', readNothing)
        .stub
    ).toContain('value: list[Any]\n');
  });

  it('reads a type or value from the module that declares it, through a re-export or `export *`', () => {
    const modules = new Map([
      ['cell:fetch', 'export type Reading = {city: string};\nexport declare function glow(): void;\n'],
      [
        'cell:latest',
        "import { type Reading } from 'cell:fetch';\nexport declare const latest: Reading;\nexport { type Reading } from 'cell:fetch';\n"
      ]
    ]);
    const {stub, code} = computeTypeScriptStub(
      [
        "export * from 'cell:latest';",
        "export { glow as shine } from 'cell:fetch';",
        "import { type Reading } from 'cell:latest';",
        "import { latest } from 'cell:latest';",
        'export declare const list: readonly Reading[];',
        'export declare const inline: import("cell:fetch").Reading;',
        'export declare const again: typeof latest;',
        "export declare const gone: import('cell:missing').Thing;"
      ].join('\n'),
      specifier => modules.get(specifier)
    );
    const lines = stub.split('\n');

    expect(stub.match(/class Reading\(TypedDict\)/g)).toHaveLength(1);
    expect(code).toEqual(['shine']);
    expect(lines).toContain('latest: Reading');
    expect(lines).toContain('list: list[Reading]');
    expect(lines).toContain('inline: Reading');
    expect(lines).toContain('again: Reading');
    expect(lines).toContain('gone: Any');
  });
});

/*
 * Helpers.
 */

function computeValueStub(type: string): string {
  return computeTypeScriptStub(`export declare const value: ${type};\n`, readNothing).stub;
}

function readNothing(): undefined {
  return undefined;
}
