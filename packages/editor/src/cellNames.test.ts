import {expect, test} from 'vitest';

import {computeNextCellName, normalizeCellNameInput, validateCellName} from '#/cellNames.ts';

test("a new cell's default name counts past every name in use and every one given, so none comes back", () => {
  expect(computeNextCellName(['cell-1', 'intro', 'cell-3'], '0')).toBe('cell-4');
  expect(computeNextCellName(['cell-1'], '5')).toBe('cell-6');
  expect(computeNextCellName([], '0')).toBe('cell-1');
});

test('default names increment exactly beyond the largest safe JavaScript number', () => {
  expect(computeNextCellName(['cell-9007199254740992'], '0')).toBe('cell-9007199254740993');
  expect(computeNextCellName([], '9007199254740993')).toBe('cell-9007199254740994');
});

test('default naming reaches the last valid name without emitting an invalid successor', () => {
  const nameLimit = 64;
  const digits = nameLimit - 'cell-'.length;
  const highest = '9'.repeat(digits);
  const penultimate = `${'9'.repeat(digits - 1)}8`;
  const lastName = `cell-${highest}`;
  expect(computeNextCellName([`cell-${penultimate}`], '0')).toBe(lastName);
  expect(validateCellName(lastName, [], undefined)).toBeUndefined();
  expect(computeNextCellName([lastName], '0')).toBeUndefined();
  expect(computeNextCellName([], highest)).toBeUndefined();
});

test('a typed name keeps to what a name holds, and what that leaves wrong is said', () => {
  expect(normalizeCellNameInput('Per Planet_Data!')).toBe('per-planet-data');
  expect(validateCellName('2nd', [], undefined)).toMatch(/starting with a letter/);
  expect(validateCellName('taken', ['taken'], 'mine')).toBe('Another cell is already named taken.');
  expect(validateCellName('mine', ['mine'], 'mine')).toBeUndefined();
  expect(validateCellName('a'.repeat(65), [], undefined)).toMatch(/at most 64/);
});
