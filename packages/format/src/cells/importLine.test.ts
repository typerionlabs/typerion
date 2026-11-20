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
    expect(writeImportLine('typerion:lab/fits', 'r', {values: ['slope', 'fit'], types: []})).toBe(
      'typerion.lab.fits::slope\ntyperion.lab.fits::fit'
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
