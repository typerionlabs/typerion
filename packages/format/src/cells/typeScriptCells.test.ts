import {describe, expect, it} from 'vite-plus/test';

import {
  checkHasTypeScriptDefaultExport,
  listTypeScriptExportPositions,
  listTypeScriptImports,
  listTypeScriptShares
} from '#/cells/typeScriptCells.ts';

/*
 * Tests.
 */

describe('listTypeScriptImports', () => {
  it('reads every form of import and re-export, in order', () => {
    const source = [
      "import {radius} from 'cell:circle';",
      'import type {Unit} from "typerion:physics/constants";',
      "import 'cell:setup';",
      "export {g} from 'typerion:physics/gravity';",
      "const later = await import('typerion:math/primes');"
    ].join('\n');
    expect(listTypeScriptImports(source)?.map(entry => entry.specifier)).toEqual([
      'cell:circle',
      'typerion:physics/constants',
      'cell:setup',
      'typerion:physics/gravity',
      'typerion:math/primes'
    ]);
  });

  it("places each at its string literal's offsets, quotes included", () => {
    const source = "import {g} from 'cell:g';\nawait import('cell:h');";
    expect(listTypeScriptImports(source)?.map(entry => source.slice(entry.from, entry.to))).toEqual([
      "'cell:g'",
      "'cell:h'"
    ]);
  });

  it('leaves out an import in a comment or a string', () => {
    const source = "// import {g} from 'typerion:physics/old';\nconst note = \"import 'cell:x'\";";
    expect(listTypeScriptImports(source)).toEqual([]);
  });

  it('tells a type-only import or re-export from one that reads a value named `type`', () => {
    const source = [
      "import type {Unit} from 'cell:a';",
      "import type * as all from 'cell:b';",
      "export type {Unit} from 'cell:c';",
      "import type  from 'cell:d';",
      "import type, {g} from 'cell:e';",
      "import {type Unit} from 'cell:f';"
    ].join('\n');
    expect(listTypeScriptImports(source)?.map(entry => entry.isTypeOnly)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false
    ]);
  });

  it('reads imports in unchecked JSX without treating JSX text or attributes as code', () => {
    const source = [
      '// @ts-nocheck',
      "import {answer} from 'cell:dependency';",
      `const note = "import 'cell:string'";`,
      "// import 'cell:comment'",
      `<div title="import 'cell:attribute'">import 'cell:text' {answer}</div>;`
    ].join('\n');
    const from = source.indexOf("'cell:dependency'");
    expect(listTypeScriptImports(source)).toEqual([
      {specifier: 'cell:dependency', from, to: from + "'cell:dependency'".length, isTypeOnly: false}
    ]);
  });

  it('uses cooked literals and quote-inclusive UTF-16 offsets in JSX', () => {
    const source = [
      'const emoji = "😀";',
      String.raw`import value from 'cell:it\'s';`,
      String.raw`export {value} from "cell:\u0061";`,
      String.raw`const later = import('cell:\x62');`,
      '<div>{0}</div>;'
    ].join('\n');
    const literals = [String.raw`'cell:it\'s'`, String.raw`"cell:\u0061"`, String.raw`'cell:\x62'`];
    expect(listTypeScriptImports(source)).toEqual(
      literals.map((literal, index) => ({
        specifier: ["cell:it's", 'cell:a', 'cell:b'][index],
        from: source.indexOf(literal),
        to: source.indexOf(literal) + literal.length,
        isTypeOnly: false
      }))
    );
  });

  it('distinguishes type-only declarations and skips computed dynamic imports in JSX', () => {
    const source = [
      "import type {A} from 'cell:a';",
      "export type {B} from 'cell:b';",
      "import type from 'cell:c';",
      "import {type D} from 'cell:d';",
      "const deferred = import('cell:e');",
      "const computed = import('cell:' + name);",
      '<div>{0}</div>;'
    ].join('\n');
    expect(listTypeScriptImports(source)?.map(({specifier, isTypeOnly}) => [specifier, isTypeOnly])).toEqual([
      ['cell:a', true],
      ['cell:b', true],
      ['cell:c', false],
      ['cell:d', false],
      ['cell:e', false]
    ]);
  });

  it('reads import types and nested dynamic imports in JSX without matching decoys', () => {
    const source = [
      'const emoji = "😀";',
      "type Model = import('typerion:lab/models').Model;",
      String.raw`type Sibling = import('typerion:lab/\u0074ypes').Sibling;`,
      "export const later = () => import('cell:lazy');",
      `const note = "import('cell:string')";`,
      "// type Fake = import('cell:comment').Fake",
      `<div title="import('cell:attribute')">import('cell:text')</div>;`
    ].join('\n');
    const literals = ["'typerion:lab/models'", String.raw`'typerion:lab/\u0074ypes'`, "'cell:lazy'"];
    expect(listTypeScriptImports(source)).toEqual(
      literals.map((literal, index) => ({
        specifier: ['typerion:lab/models', 'typerion:lab/types', 'cell:lazy'][index],
        from: source.indexOf(literal),
        to: source.indexOf(literal) + literal.length,
        isTypeOnly: index < 2
      }))
    );
  });

  it('does not attribute recovered or unfinished import owners to a literal', () => {
    const source = [
      "import 'cell:before';",
      "import {broken from 'cell:not-an-import';",
      "import 'cell:after';",
      '<div />;',
      "import('cell:unfinished'"
    ].join('\n');
    expect(listTypeScriptImports(source)?.map(entry => entry.specifier)).toEqual([
      'cell:before',
      'cell:after'
    ]);
  });
});

describe('checkHasTypeScriptDefaultExport', () => {
  it('recognizes an anonymous default without inventing a definition token', () => {
    const source = 'export default 42 as const;';
    expect(checkHasTypeScriptDefaultExport(source)).toBe(true);
    expect(listTypeScriptExportPositions(source)?.has('default')).toBe(false);
  });

  it('keeps default declarations separate from JSX text and strings', () => {
    const source = `const box = <p>export default 1</p>;\nconst note = 'export default 2';`;
    expect(checkHasTypeScriptDefaultExport(source)).toBe(false);
    expect(checkHasTypeScriptDefaultExport(`${source}\nexport default interface Shape {value: number}`)).toBe(
      true
    );
  });
});

describe('listTypeScriptExportPositions', () => {
  it('keeps UTF-16 coordinates through astral text and CRLF for value and type declarations', () => {
    const source = [
      '// 🪐',
      'export const 𐐀 = 1;',
      'export const plain: number = 2;',
      'export function fn() {}',
      'export class Box {}',
      'export type Shape = number;',
      'export interface Unit {x: number}'
    ].join('\r\n');
    const positions = listTypeScriptExportPositions(source);
    expect(positions?.get('𐐀')).toEqual({from: 20, to: 22});
    expect(positions).toEqual(
      new Map(
        ['𐐀', 'plain', 'fn', 'Box', 'Shape', 'Unit'].map(name => [
          name,
          {from: source.indexOf(name), to: source.indexOf(name) + name.length}
        ])
      )
    );
    expect([...(positions ?? [])].map(([name, span]) => [name, source.slice(span.from, span.to)])).toEqual([
      ['𐐀', '𐐀'],
      ['plain', 'plain'],
      ['fn', 'fn'],
      ['Box', 'Box'],
      ['Shape', 'Shape'],
      ['Unit', 'Unit']
    ]);
  });

  it('preserves decoded quoted names and alias tokens without matching comments or strings', () => {
    const source = [
      '// export const alias = 0;',
      'const note = "export const fake = 0";',
      'const local = 1;',
      'type Local = number;',
      'export {local, local as alias, local as "raw name", local as "a\\u0062"};',
      'export type {Local as Kind};'
    ].join('\r\n');
    const positions = listTypeScriptExportPositions(source);
    expect([...(positions?.keys() ?? [])]).toEqual(['local', 'alias', 'raw name', 'ab', 'Kind']);
    const tokens = [
      ['local', 'local'],
      ['alias', 'alias'],
      ['raw name', '"raw name"'],
      ['ab', '"a\\u0062"'],
      ['Kind', 'Kind']
    ] as const;
    for (const [name, token] of tokens) {
      const span = positions?.get(name);
      const from =
        name === 'local' ? source.indexOf('export {local') + 'export {'.length : source.lastIndexOf(token);
      expect(span).toEqual({from, to: from + token.length});
      expect(source.slice(span?.from, span?.to)).toBe(token);
    }
  });

  it('keeps authored named and namespace re-exports but no synthetic bare-star names', () => {
    const source = [
      'export {value as renamed, "input name" as "output name"} from "cell:a";',
      'export type {Unit as Kind} from "cell:b";',
      'export * as namespace from "cell:c";',
      'export * from "cell:d";'
    ].join('\n');
    const positions = listTypeScriptExportPositions(source);
    expect([...(positions?.keys() ?? [])]).toEqual(['renamed', 'output name', 'Kind', 'namespace']);
    for (const [name, token] of [
      ['renamed', 'renamed'],
      ['output name', '"output name"'],
      ['Kind', 'Kind'],
      ['namespace', 'namespace']
    ] as const) {
      const span = positions?.get(name);
      const from = source.indexOf(token);
      expect(span).toEqual({from, to: from + token.length});
      expect(source.slice(span?.from, span?.to)).toBe(token);
    }
    expect(listTypeScriptExportPositions('export * from "cell:a";')).toEqual(new Map());
  });

  it('uses a named default identifier instead of the default keyword', () => {
    for (const source of [
      'export default function named() {}',
      'export default class named {}',
      'const named = 1; export {named as default};'
    ]) {
      const from = source.lastIndexOf('named');
      const span = listTypeScriptExportPositions(source)?.get('default');
      expect(span).toEqual({from, to: from + 'named'.length});
      expect(source.slice(span?.from, span?.to)).toBe('named');
    }
  });

  it('omits defaults for which the lexer has no authored local identifier', () => {
    for (const source of [
      'export default 1;',
      'export default function() {}',
      'export default class {}',
      'const local = 1; export default local;'
    ]) {
      expect(listTypeScriptExportPositions(source)).toEqual(new Map());
    }
  });

  it('returns no entries for fake exports and undefined for unsupported JSX', () => {
    expect(listTypeScriptExportPositions('// export const fake = 0;\nconst note = "export {fake}";')).toEqual(
      new Map()
    );
    expect(
      listTypeScriptExportPositions("import {a} from 'cell:a';\nexport const el = <p>{a}</p>;")
    ).toBeUndefined();
  });
});

describe('listTypeScriptShares', () => {
  it('says where each export comes from: written here, imported then exported, re-exported, or passed on whole', () => {
    const source = [
      "import {a as b} from 'cell:x';",
      "export {byKey as measuredByName} from 'cell:measured';",
      'const q = 1;',
      'export {q as r, b};',
      '/* export const fake = 1 */',
      'const note = `export const fake = 2`;',
      'export const total = 2;',
      "export * from 'cell:rest';"
    ].join('\n');
    const total = source.indexOf('total');

    expect(listTypeScriptShares(source, 'measuredByName')).toEqual([
      {kind: 'imported', specifier: 'cell:measured', name: 'byKey'}
    ]);
    expect(listTypeScriptShares(source, 'b')).toEqual([{kind: 'imported', specifier: 'cell:x', name: 'a'}]);
    expect(listTypeScriptShares(source, 'r')).toEqual([
      {kind: 'written', from: source.indexOf('q as'), to: source.indexOf('q as') + 1}
    ]);
    expect(listTypeScriptShares(source, 'total')).toEqual([{kind: 'written', from: total, to: total + 5}]);
    expect(listTypeScriptShares(source, 'fake')).toEqual([
      {kind: 'imported', specifier: 'cell:rest', name: 'fake'}
    ]);
  });
});
