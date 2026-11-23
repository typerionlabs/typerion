import {expect, test} from 'vite-plus/test';

import {findShareDefinition} from '#/cells/shareDefinitions.ts';

/*
 * Tests.
 */

test("a name another language shares is found at its assignment, its `def`, or R's `<-`", () => {
  const source = 'rate.max <- 3\nlimit: int = 4\nlimits = 5\n\nclass Fit:\n    pass\n';

  expect(findShareDefinition(source, 'rate.max')).toEqual({from: 0, to: 8});
  expect(findShareDefinition(source, 'limit')).toEqual({from: 14, to: 19});
  expect(findShareDefinition(source, 'Fit')).toEqual({from: 47, to: 50});
  expect(findShareDefinition(source, 'missing')).toBeUndefined();
});

test('finds annotated assignments after semicolons at authored positions', () => {
  const source = 'text = "; b: int = 0"; from cell.a import a; b: int = a + 1';
  const from = source.lastIndexOf('b:');
  expect(findShareDefinition(source, 'b')).toEqual({from, to: from + 1});
});
