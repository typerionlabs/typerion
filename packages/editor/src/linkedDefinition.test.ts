import {expect, test} from 'vitest';

import {findDefinitionPlace} from '#/linkedDefinition.ts';
import type {DefinitionPlace} from '#/linkedDefinition.ts';

/*
 * Constants.
 */

const LIGHT =
  "const notes = `export function computeGlowColor() {}`;\n\nexport function computeGlowColor(kelvin: number): string {\n  return 'white';\n}\n";

const TYPESCRIPT_CELLS = [
  {name: 'early', language: 'py', source: 'total = 0\n'},
  {name: 'a', language: 'ts', source: '/* export const total = 3 */\nconst total = 1;\n'},
  {name: 'b', language: 'ts', source: 'const unit = 1;\nexport const total = 2;\n'},
  {name: 'light', language: 'ts', source: LIGHT},
  {name: 'measured', language: 'data', source: 'name,kelvin\nRigel,12100\n'},
  {name: 'private', language: 'ts', source: 'export const hidden = 1;\n'},
  {
    name: 'exports',
    language: 'ts',
    source:
      "export {computeGlowColor} from 'cell:light';\nexport {rows as measuredByName} from 'cell:measured';\nexport * from 'cell:b';\n"
  }
] as const;

const ZONE = 'import math\n\ndef warm_distance_au(luminosity, kelvin):\n    return math.sqrt(luminosity)\n';

const PYTHON_CELLS = [
  {name: 'zone', language: 'py', source: `${ZONE}__all__ = ['warm_distance_au']\n`},
  {name: 'scale', language: 'r', source: "#' @export\nscaled <- 3\n"},
  {
    name: 'exports',
    language: 'py',
    source:
      "from cell.zone import warm_distance_au as warm\nlimit = 2\n__all__ = ['warm', 'limit', 'listed']\n"
  }
] as const;

/*
 * Tests.
 */

test('follows the exports cell to the cell that writes a name, past cells that declare it without sharing it', async () => {
  expect(await findDefinitionPlace(TYPESCRIPT_CELLS, 'total')).toEqual(
    placeOf('b', 'const unit = 1;\nexport const total = 2;\n', 'total')
  );
  expect(await findDefinitionPlace(TYPESCRIPT_CELLS, 'computeGlowColor')).toEqual(
    placeOf('light', LIGHT, 'computeGlowColor', LIGHT.lastIndexOf('export function'))
  );
  expect(await findDefinitionPlace(TYPESCRIPT_CELLS, 'measuredByName')).toMatchObject({
    cellName: 'measured',
    line: 1
  });
});

test('follows a Python exports cell through an aliased cell import, and finds what it writes itself', async () => {
  expect(await findDefinitionPlace(PYTHON_CELLS, 'warm')).toMatchObject({cellName: 'zone', line: 3});
  expect(await findDefinitionPlace(PYTHON_CELLS, 'limit')).toMatchObject({cellName: 'exports', line: 2});
  expect(await findDefinitionPlace(PYTHON_CELLS, 'listed')).toMatchObject({cellName: 'exports', line: 3});
});

test('finds nothing for a name the exports cell never shares, though a cell above declares it', async () => {
  expect(await findDefinitionPlace(TYPESCRIPT_CELLS, 'hidden')).toBeUndefined();
  expect(await findDefinitionPlace(TYPESCRIPT_CELLS, 'unit')).toBeUndefined();
  expect(await findDefinitionPlace(PYTHON_CELLS, 'scaled')).toBeUndefined();
});

/*
 * Helpers.
 */

function placeOf(cellName: string, source: string, name: string, after = 0): DefinitionPlace {
  const from = source.indexOf(name, after);
  return {cellName, from, to: from + name.length, line: source.slice(0, from).split('\n').length};
}
