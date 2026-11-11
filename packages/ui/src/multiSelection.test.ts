import {expect, test} from 'vitest';

import {
  checkCanClear,
  checkCanPick,
  clearShown,
  computeOptionIndex,
  computeShown,
  computeSummary,
  dropUnknown,
  pickShown,
  replaceShown
} from '#/multiSelection.ts';

/*
 * Constants.
 */

const PLANETS = [
  {value: 'mercury', label: 'Mercury'},
  {value: 'venus', label: 'Venus'},
  {value: 'earth', label: 'Earth'},
  {value: 'mars', label: 'Mars'}
];

const INDEX = computeOptionIndex('Planets', PLANETS);

const EVERY = computeShown(PLANETS, '', () => true);

/** Mercury and Mars, as a search for "m" matches them. */
const M_PLANETS = computeShown(PLANETS, 'm', (label, query) => label.toLowerCase().includes(query));

/*
 * Tests.
 */

test('options whose values repeat say which', () => {
  expect(() => computeOptionIndex('Planets', [...PLANETS, {value: 'venus', label: 'Venus again'}])).toThrow(
    '"Planets" has the option value "venus" more than once.'
  );
});

test('a value none of the options has is dropped, and a known selection is kept as it is', () => {
  const known = ['venus', 'earth'];

  expect(dropUnknown(['venus', 'pluto', 'earth'], INDEX)).toEqual(['venus', 'earth']);
  expect(dropUnknown(known, INDEX)).toBe(known);
});

test("picking every shown option is `all` with no search, and a list of today's options with one", () => {
  expect(pickShown(['venus'], INDEX, EVERY)).toBe('all');
  expect(pickShown(['earth'], INDEX, M_PLANETS)).toEqual(['mercury', 'earth', 'mars']);
});

test('clearing the shown options keeps the hidden ones, out of `all` too', () => {
  expect(clearShown('all', PLANETS, M_PLANETS)).toEqual(['venus', 'earth']);
  expect(clearShown(['mars', 'earth'], PLANETS, M_PLANETS)).toEqual(['earth']);
  expect(clearShown(['venus'], PLANETS, EVERY)).toEqual([]);
});

test('a pick among the shown options leaves the hidden ones, and every option picked stays a list', () => {
  expect(replaceShown(['earth', 'mercury'], PLANETS, INDEX, M_PLANETS, new Set(['mars', 'earth']))).toEqual([
    'earth',
    'mars'
  ]);
  expect(replaceShown('all', PLANETS, INDEX, M_PLANETS, new Set(['mars']))).toEqual([
    'venus',
    'earth',
    'mars'
  ]);
  expect(
    replaceShown(['venus'], PLANETS, INDEX, EVERY, new Set(['mars', 'mercury', 'earth', 'venus']))
  ).toEqual(['mercury', 'venus', 'earth', 'mars']);
});

test('the actions are available only when they would change the selection', () => {
  expect(checkCanPick('all', M_PLANETS)).toBe(false);
  expect(checkCanPick(['mercury', 'mars'], M_PLANETS)).toBe(false);
  expect(checkCanPick(['mercury'], M_PLANETS)).toBe(true);
  expect(
    checkCanPick(
      PLANETS.map(planet => planet.value),
      EVERY
    )
  ).toBe(true);
  expect(checkCanClear(['venus'], M_PLANETS)).toBe(false);
  expect(checkCanClear(['mars'], M_PLANETS)).toBe(true);
  expect(
    checkCanClear(
      'all',
      computeShown(PLANETS, 'x', () => false)
    )
  ).toBe(false);
});

test('a summary names `all`, none, one option by its label, or a count', () => {
  expect(computeSummary('all', PLANETS, INDEX)).toBe('All');
  expect(computeSummary([], PLANETS, INDEX)).toBe('None');
  expect(computeSummary(['earth'], PLANETS, INDEX)).toBe('Earth');
  expect(computeSummary(['venus', 'mars'], PLANETS, INDEX)).toBe('2 selected');
});
