import {describe, expect, it} from 'vite-plus/test';

import {listSharedTypeNames, writeImportLine} from '#/cells/importLine.ts';

/*
 * Tests.
 */

describe('writeImportLine', () => {
  it('imports values and types by name in TypeScript', () => {
    expect(
      writeImportLine('typerion:examples/stars', 'ts', {values: ['glow', 'stars'], types: ['Star']})
    ).toBe("import {glow, stars, type Star} from 'typerion:examples/stars';");
  });

  it("writes Python's module path, with a handle and dashes as Python spells them", () => {
    expect(writeImportLine('typerion:@milo/my-data', 'py', {values: ['total', 'rows'], types: []})).toBe(
      'from typerion.handle.milo.my_data import total, rows'
    );
  });

  it("writes R's read of each name on a line of its own", () => {
    expect(writeImportLine('typerion:lab/fits', 'r', {values: ['slope', 'model'], types: []})).toBe(
      'typerion.lab.fits::slope\ntyperion.lab.fits::model'
    );
  });
});

describe('writeImportLine with names a language reads its own way', () => {
  it('imports a name that is both a value and a type once, as the value', () => {
    expect(
      writeImportLine('typerion:lab/schemas', 'ts', {values: ['Star', 'stars'], types: ['Star', 'Row']})
    ).toBe("import {Star, stars, type Row} from 'typerion:lab/schemas';");
  });

  it("writes an R name it can't read bare in backticks", () => {
    expect(writeImportLine('typerion:lab/fits', 'r', {values: ['my model', 'if', 'slope'], types: []})).toBe(
      'typerion.lab.fits::`my model`\ntyperion.lab.fits::`if`\ntyperion.lab.fits::slope'
    );
  });

  it('leaves out a name the language cannot import', () => {
    expect(writeImportLine('typerion:lab/fits', 'ts', {values: ['default', 'a b', 'model'], types: []})).toBe(
      "import {model} from 'typerion:lab/fits';"
    );
    expect(writeImportLine('typerion:lab/fits', 'py', {values: ['class', 'model'], types: []})).toBe(
      'from typerion.lab.fits import model'
    );
    expect(writeImportLine('typerion:lab/fits', 'r', {values: ['a`b', 'model'], types: []})).toBe(
      'typerion.lab.fits::model'
    );
  });
});

describe('listSharedTypeNames', () => {
  it('lists declared and re-exported types once each, and nothing for a native cell', () => {
    const source = [
      "export {stars, type Star} from 'cell:catalog';",
      "export type {Row} from 'cell:measured';",
      'export interface Star {readonly name: string}',
      'export const glow = 1;'
    ].join('\n');

    expect(listSharedTypeNames({language: 'ts', source})).toEqual(['Star', 'Row']);
    expect(listSharedTypeNames({language: 'sql', source: 'select 1'})).toEqual(['Row']);
    expect(listSharedTypeNames({language: 'py', source: 'export type X = 1'})).toEqual([]);
  });
});
