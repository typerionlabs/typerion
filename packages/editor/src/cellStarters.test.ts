import {expect, test} from 'vitest';

import {computeCellStarter} from '#/cellStarters.ts';
import type {StarterCell} from '#/cellStarters.ts';

/*
 * Constants.
 */

const CONFIG: StarterCell = {
  name: 'config',
  language: 'ts',
  source:
    'export const speed = 3;\nexport function double(x: number) {\n  return x * 2;\n}\nconst hidden = 1;',
  isInError: false
};

const BROKEN: StarterCell = {
  name: 'broken',
  language: 'ts',
  source: 'export const bad = 1;',
  isInError: true
};

const FITS: StarterCell = {
  name: 'fit-model',
  language: 'py',
  source: "slope = 2\n__all__ = ['slope']",
  isInError: false
};

const PLANETS: StarterCell = {
  name: 'planet-moons',
  language: 'data',
  source: 'name,moons\nmars,2',
  isInError: false
};

const HEAVY: StarterCell = {
  name: 'heavy',
  language: 'sql',
  source: 'select *\nfrom cell.planet_moons\nwhere moons > 1',
  isInError: false
};

/*
 * Tests.
 */

test('a new code cell imports what the nearest cell above shares, passing over one in error', async () => {
  expect(await computeCellStarter('ts', [CONFIG, BROKEN])).toBe(
    "import {speed, double} from 'cell:config';\n\n"
  );
  expect(await computeCellStarter('py', [CONFIG, FITS])).toBe('from cell.fit_model import slope\n\n');
});

test('a Lua starter imports values from the nearest usable cell', async () => {
  const data = {...CONFIG, name: 'data', source: 'export const count = 1;'};
  expect(await computeCellStarter('lua', [data, BROKEN])).toBe(
    'local count = require("cell.data").count\n\n'
  );
});

test('starters import every runtime binding and mark types, but never import declarations', async () => {
  const source = [
    'const local = 1;',
    'export {local, local as renamed};',
    'export const {a, nested: {b}} = {a: 1, nested: {b: 2}}, c = 3;',
    'export const [first, ...rest] = [1, 2];',
    'export enum Mode {On}',
    'export type Row = {value: number};',
    'export interface Options {enabled: boolean}',
    'export declare const absent: number;',
    'declare const onlyDeclared: number;',
    'export {onlyDeclared};',
    'export declare class Missing {}'
  ].join('\n');
  const cell = {...CONFIG, source};
  expect(await computeCellStarter('ts', [cell])).toBe(
    "import {local, renamed, a, b, c, first, rest, Mode, type Row, type Options} from 'cell:config';\n\n"
  );
  expect(await computeCellStarter('py', [cell])).toBe(
    'from cell.config import local, renamed, a, b, c, first, rest, Mode\n\n'
  );
});

test('a Python starter skips a nearer cell that exports only types', async () => {
  expect(await computeCellStarter('py', [FITS, {...CONFIG, source: 'export type Row = string;'}])).toBe(
    'from cell.fit_model import slope\n\n'
  );
});

test.each([
  'import type {Row} from "cell:types";',
  'import {type Row} from "cell:types";',
  'import {type SourceRow as Row, value} from "cell:types";',
  'import type Row from "cell:types";'
])('a type imported with %s stays type-only when re-exported', async imported => {
  const cell = {...CONFIG, source: `${imported}\nexport {Row};\nexport const count = 1;`};
  expect(await computeCellStarter('ts', [cell])).toBe("import {type Row, count} from 'cell:config';\n\n");
  expect(await computeCellStarter('py', [cell])).toBe('from cell.config import count\n\n');
});

test.each(['export type * from "cell:types";', 'export /* shared types */ type * from "cell:types";'])(
  'a wildcard type re-export never becomes a synthetic runtime or type name: %s',
  async source => {
    const cell = {...CONFIG, source};
    expect(await computeCellStarter('ts', [CONFIG, {...cell, name: 'types-only'}])).toBe(
      "import {speed, double} from 'cell:config';\n\n"
    );
    expect(await computeCellStarter('py', [CONFIG, {...cell, name: 'types-only'}])).toBe(
      'from cell.config import speed, double\n\n'
    );
  }
);

test('a value imported under a name containing type stays available to a Python starter', async () => {
  const cell = {...CONFIG, source: 'import {type as ValueType} from "cell:types";\nexport {ValueType};'};
  expect(await computeCellStarter('py', [cell])).toBe('from cell.config import ValueType\n\n');
});

test('a new query reads the nearest table above it, a data cell or a query, by its name as SQL writes it', async () => {
  expect(await computeCellStarter('sql', [PLANETS])).toBe('select *\nfrom cell.planet_moons');
  expect(await computeCellStarter('sql', [PLANETS, HEAVY, CONFIG])).toBe('select *\nfrom cell.heavy');
});

test('a new query passes over a table in error, and starts blank with no table above it', async () => {
  expect(await computeCellStarter('sql', [PLANETS, {...HEAVY, isInError: true}])).toBe(
    'select *\nfrom cell.planet_moons'
  );
  expect(await computeCellStarter('sql', [CONFIG, FITS])).toBe('');
  expect(await computeCellStarter('sql', [])).toBe('');
});
