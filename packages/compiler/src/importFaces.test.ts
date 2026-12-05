import {readFile} from 'node:fs/promises';

import {beforeAll, describe, expect, it} from 'vite-plus/test';

import {createCompileTools, readCompilers} from '#/compileTools.ts';
import {computeBaseFiles} from '#/notebookProgram.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';
import type {TypeScriptChecker, TypeScriptSession} from '#/types/compile.ts';

/*
 * Constants.
 */

const BASE = computeBaseFiles({packages: new Map(), declarationFiles: new Map(), revision: ''});
const OWNERSHIP = 'Imported values belong to the cell that made them. Copy the value to change it.';

/*
 * Tests.
 */

describe('import faces', () => {
  // Each check gets its own session, while the compiled WebAssembly is shared.
  let checker: TypeScriptChecker;
  beforeAll(async () => {
    checker = await loadTsrsChecker(await readFile(new URL('./vendor/tsrs/tsrs.wasm', import.meta.url)));
  });

  it('relates TS18046 to the imported cell, not to a shadowing local or an ordinary unknown', async () => {
    const result = await checkSources(checker, {
      'cells/source': 'export declare const rows: unknown;',
      'cells/relay': "export {rows} from 'cell:source';",
      'cells/reader': `import {rows as imported} from 'cell:source';
import * as upstream from 'cell:source';
import {rows as forwarded} from 'cell:relay';
imported.map(() => 1);
upstream.rows.map(() => 1);
forwarded.map(() => 1);
function local(imported: unknown) { imported.map(() => 1); }
const own: unknown = [];
own.map(() => 1);`
    });
    expect(
      result.diagnostics
        .filter(diagnostic => diagnostic.code === 18046)
        .map(diagnostic => diagnostic.unknownCell)
    ).toEqual(['source', 'source', 'relay', undefined, undefined]);
  });

  it('protects named, namespace, dynamic and notebook imports while local construction stays mutable', async () => {
    const result = await checkSources(checker, {
      'cells/source': `export const rows = [{nested: {n: 1}}]; rows[0].nested.n = 2; rows.push({nested:{n:3}});`,
      'cells/reader': `import {rows} from 'cell:source';
import * as all from 'cell:source';
import {settings} from 'typerion:book';
rows[0].nested.n = 4;
all.rows.push({nested:{n:5}});
(await import('cell:source')).rows[0].nested.n = 6;
settings.n = 7;`,
      'deps/book': 'export const settings = {n:1}; settings.n = 2;'
    });
    expect(result.diagnostics.map(diagnostic => [diagnostic.fileName, diagnostic.code])).toEqual([
      ['/notebook/cells/reader.ts', 2540],
      ['/notebook/cells/reader.ts', 2339],
      ['/notebook/cells/reader.ts', 2540],
      ['/notebook/cells/reader.ts', 2540]
    ]);
    for (const diagnostic of result.diagnostics) {
      expect(diagnostic.text).toContain(OWNERSHIP);
    }
  });

  it('preserves tuples, generics, type exports, callables and constructors', async () => {
    const result = await checkSources(checker, {
      'cells/source': `export type Box<T> = {value:T};
export const Box = {n:1};
export class Item<T> {constructor(public value:T) {}}
export function identity<T>(value:T):T {return value;}
export const tuple: [string, {n:number}?] = ['first', {n:1}];
export const factory = Object.fromEntries([['a', {n:1}]]);
export const boxes: Box<{n:number}>[] = [{value:{n:1}}];`,
      'cells/reader': `import {Item, identity, tuple, factory, boxes, Box} from 'cell:source';
export const item: Item<string> = new Item(identity('hello'));
export const box: Box<number> = {value:1};
export const head: string = tuple[0];
tuple[1]!.n = 2;
factory.a.n = 2;
boxes[0].value.n = 2;
Box.n = 2;`
    });
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual([2540, 2540, 2540, 2540]);
  });

  it('protects aliases, re-exports and declared native snapshots', async () => {
    const result = await checkSources(checker, {
      'cells/source': 'const local = {nested:{n:1}}; export {local as data};',
      'cells/forward': "export {data} from 'cell:source';",
      'cells/native': 'export declare const rows: {n:number}[];',
      'cells/reader': `import {data} from 'cell:forward'; import {rows} from 'cell:native';
data.nested.n = 2; rows[0].n = 2;`
    });
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual([2540, 2540]);
  });

  it('protects destructured and default data in JSX modules without changing type or callable exports', async () => {
    const result = await checkSources(checker, {
      'node_modules/react/jsx-runtime.d': 'export namespace JSX {interface IntrinsicElements {div: {}}}',
      'cells/source.tsx': `export const element = <div />;
export const {nested: data} = {nested: {n:1}};
const local = {n:2};
export {local as renamed};
export type Shape = {n:number};
export {type Shape as Alias};
export const date = new Date();
export const callable = Object.assign(<T,>(value:T) => value, {n:1});
export default {n:3};`,
      'cells/reader': `import original, {data, renamed, date, callable} from 'cell:source';
import type {Alias} from 'cell:source';
export const own: Alias = {n:4};
date.setFullYear(2026);
callable.n = callable(2);
data.n = 2;
renamed.n = 3;
original.n = 4;`
    });
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual([2540, 2540, 2540]);
  });

  it('protects handle payloads without rejecting their setters or private copies', async () => {
    const result = await checkSources(checker, {
      'cells/source': `import {signal} from 'typerion:signal';
export const state = signal({nested:{n:1}});
export const map = new Map([['a', {n:1}]]);
export const set = new Set([{n:1}]);`,
      'cells/reader': `import {state,map,set} from 'cell:source';
state.set({nested:{n:2}});
state.get().nested.n = 3;
map.set('b', {n:2}); set.add({n:2});
const own = {nested: {...state.get().nested}}; own.nested.n = 4;`
    });
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual([2540, 2339, 2339]);
  });

  it('keeps one rejected sort error without hiding an unrelated untyped callback', async () => {
    const result = await checkSources(checker, {
      'cells/source': 'export const rows = [{n:1}, {n:2}];',
      'cells/reader': `import {rows} from 'cell:source';
rows.sort((a,b) => a.n-b.n);
export const unrelated = value => value;`
    });
    expect(
      result.diagnostics.map(diagnostic => diagnostic.code),
      JSON.stringify(result.diagnostics)
    ).toEqual([2339, 7006]);
    expect(result.diagnostics[0]?.text).toContain(OWNERSHIP);
    expect(result.diagnostics[1]?.text).toContain("'value'");
  });

  it('does not blame imported ownership for incompatible rows or local readonly values', async () => {
    const result = await checkSources(checker, {
      'cells/source': 'export const rows: object[] = [{}]; export const map = new Map<string, string>();',
      'cells/reader': `import {rows, map} from 'cell:source';
declare function table(rows: readonly Readonly<Record<string, unknown>>[]): void;
table(rows);
const local: {readonly n: number} = {n: 1};
local.n = 2;
const own: object[] = [{}];
table(own);
declare function numbers(values: ReadonlyMap<string, number>): void;
numbers(map);
export function shadow(rows: {readonly n: number}) {rows.n = 3;}`
    });
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual([2345, 2540, 2345, 2345, 2540]);
    for (const diagnostic of result.diagnostics) {
      expect(diagnostic.text).not.toContain(OWNERSHIP);
    }
  });

  it('explains passing protected arrays to a mutating consumer', async () => {
    const result = await checkSources(checker, {
      'cells/source': 'export const rows = [1, 2];',
      'cells/reader': `import {rows} from 'cell:source';
declare function mutate(values: number[]): void;
mutate(rows);`
    });
    expect(result.diagnostics.map(diagnostic => diagnostic.code)).toEqual([4104]);
    expect(result.diagnostics[0]?.text).toContain(OWNERSHIP);
  });
});

/*
 * Helpers.
 */

async function checkSources(checker: TypeScriptChecker, sources: Readonly<Record<string, string>>) {
  const sessions: TypeScriptSession[] = [];
  const tools = createCompileTools(
    {
      startSession: (root, files) => {
        const session = checker.startSession(root, files);
        sessions.push(session);
        return session;
      }
    },
    fetch
  );
  try {
    return await readCompilers(tools).checkTypeScript(
      BASE,
      new Map(
        Object.entries(sources).map(([path, source]) => [
          `/notebook/${path.endsWith('.tsx') ? path : `${path}.ts`}`,
          source
        ])
      )
    );
  } finally {
    for (const session of sessions) {
      session.dispose();
    }
  }
}
