import {describe, expect, test} from 'vite-plus/test';

import {computeTableData} from '#/sandbox/tables.ts';
import {createTableSelections, readTableSelection} from '#/sandbox/tableSelection.ts';

/*
 * Constants.
 */

const PLANETS = [
  {name: 'Venus', moons: 0},
  {name: 'Earth', moons: 1},
  {name: 'Mars', moons: 2}
] as const;

/*
 * Tests.
 */

describe('createTableSelections', () => {
  test('starts empty, and gives the picked rows themselves, in the table order', () => {
    const {selections, bind} = createRecorded();
    const binding = bind(PLANETS, {select: 'many', key: 'name'});
    expect(binding.value.get()).toEqual([]);

    selections.set('planets', ['Mars', 'Venus'], 1);
    expect(binding.value.get()).toEqual([PLANETS[0], PLANETS[2]]);
    expect((binding.value.get() as readonly unknown[])[0]).toBe(PLANETS[0]);
  });

  test('gives one row or undefined for a table of one pick', () => {
    const {selections, bind} = createRecorded();
    const binding = bind(PLANETS, {select: 'one'});
    expect(binding.value.get()).toBeUndefined();
    selections.set('planets', [JSON.stringify(['Earth', '1'])], 1);
    expect(binding.value.get()).toBe(PLANETS[1]);
  });

  test('keeps the picks new rows still hold by key, and reports the ones it drops', () => {
    const {selections, dropped, bind} = createRecorded();
    bind(PLANETS, {select: 'many', key: 'name'});
    selections.set('planets', ['Earth', 'Mars'], 3);

    const next = [
      {name: 'Earth', moons: 1},
      {name: 'Jupiter', moons: 95}
    ];
    const binding = bind(next, {select: 'many', key: 'name'});
    expect(binding.value.get()).toEqual([next[0]]);
    expect(dropped).toEqual([['planets', ['Earth'], 1, 3]]);
  });

  test('knows a row by all of its values without a key, so a changed value drops it', () => {
    const {selections, dropped, bind} = createRecorded();
    bind(PLANETS, {select: 'many'});
    selections.set('planets', [JSON.stringify(['Earth', '1'])], 1);
    const binding = bind([{name: 'Earth', moons: 2}], {select: 'many'});
    expect(binding.value.get()).toEqual([]);
    expect(dropped).toEqual([['planets', [], 1, 1]]);
  });

  test('holds picks sent before the cell runs, for its first run', () => {
    const {selections, dropped, bind} = createRecorded();
    selections.set('planets', ['Mars'], 1);
    expect(bind(PLANETS, {select: 'many', key: 'name'}).value.get()).toEqual([PLANETS[2]]);
    expect(dropped).toEqual([]);
  });

  test('reports a pick the rows never had, which a reader may have made on a published table', () => {
    const {selections, dropped, bind} = createRecorded();
    const binding = bind(PLANETS, {select: 'many', key: 'name'});
    selections.set('planets', ['Mars', 'Pluto'], 2);
    expect(binding.value.get()).toEqual([PLANETS[2]]);
    expect(dropped).toEqual([['planets', ['Mars'], 1, 2]]);
  });

  test('reports the extra picks a table of one pick drops, keeping the latest', () => {
    const {selections, dropped, bind} = createRecorded();
    const binding = bind(PLANETS, {select: 'one', key: 'name'});

    selections.set('planets', ['Venus', 'Mars'], 4);

    expect(binding.value.get()).toBe(PLANETS[2]);
    expect(dropped).toEqual([['planets', ['Mars'], 1, 4]]);
  });

  test('picks every row a match keeps but the ones it names, and follows the match into new rows', () => {
    const {selections, dropped, bind} = createRecorded();
    const binding = bind(PLANETS, {select: 'many', key: 'name'});

    selections.setMatch('planets', {search: 'r', filters: [], exceptRowIds: ['Mars', 'Pluto']}, 1);
    expect(binding.value.get()).toEqual([PLANETS[1]]);
    expect([...(selections.readPicked('planets') ?? [])]).toEqual([1]);

    const next = [...PLANETS, {name: 'Jupiter', moons: 95}];
    expect(bind(next, {select: 'many', key: 'name'}).value.get()).toEqual([next[1], next[3]]);
    expect(dropped).toEqual([]);
  });

  test('drops a match whose filter names a column the new rows lack to no picks, and tells the page, never picking every row', () => {
    const {selections, dropped, bind} = createRecorded();
    bind(PLANETS, {select: 'many', key: 'name'});
    selections.setMatch(
      'planets',
      {search: '', filters: [{column: 'moons', kind: 'range', min: 1}], exceptRowIds: []},
      2
    );

    const binding = bind([{name: 'Earth'}, {name: 'Jupiter'}], {select: 'many', key: 'name'});

    expect(binding.value.get()).toEqual([]);
    expect(dropped).toEqual([['planets', [], 2, 2]]);
  });

  test('drops a match held for a table that runs again as one of one pick, and tells the page', () => {
    const {selections, dropped, bind} = createRecorded();
    selections.setMatch('planets', {search: '', filters: [], exceptRowIds: []}, 1);

    const binding = bind(PLANETS, {select: 'one', key: 'name'});

    expect(binding.value.get()).toBeUndefined();
    expect(dropped).toEqual([['planets', [], 1, 1]]);
  });

  test('forgets the picks of a cell the notebook no longer has, though it never ran', () => {
    const {selections, bind} = createRecorded();
    selections.set('planets', ['Mars'], 1);

    selections.keepOnly(new Set(['other']));

    expect(bind(PLANETS, {select: 'many', key: 'name'}).value.get()).toEqual([]);
  });

  test('names a mistake in the author’s terms', () => {
    const {bind} = createRecorded();
    expect(() => bind(PLANETS, {select: 'all'})).toThrow("select takes 'one' or 'many', not 'all'.");
    expect(() => bind(PLANETS, {select: 'many', key: 'nam'})).toThrow(
      'key "nam" is not a column of this table. Its columns are name, moons.'
    );
    expect(() => bind([...PLANETS, {name: 'Earth', moons: 3}], {select: 'many', key: 'name'})).toThrow(
      'Rows 2 and 4 have the same name, "Earth". A key names one row, so each row needs its own.'
    );
    expect(() => bind([{name: null, moons: 1}], {select: 'many', key: 'name'})).toThrow('Row 1 has no name.');
  });

  test('lets an empty table select, with nothing to pick', () => {
    const {bind} = createRecorded();
    expect(bind([], {select: 'many', key: 'name'}).value.get()).toEqual([]);
  });
});

/*
 * Helpers.
 */

/** A store of selections, with every report of dropped picks it made. */
function createRecorded() {
  const dropped: (readonly [string, readonly string[], number, number])[] = [];
  const selections = createTableSelections((cellName, rowIds, droppedCount, revision) =>
    dropped.push([cellName, rowIds, droppedCount, revision])
  );
  const bind = (rows: readonly Readonly<Record<string, unknown>>[], options: unknown) => {
    const {data} = computeTableData(rows);
    return selections.bind('planets', data, rows, readTableSelection(options, data));
  };
  return {selections, dropped, bind};
}
