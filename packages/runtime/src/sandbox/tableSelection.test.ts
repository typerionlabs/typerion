import {describe, expect, test, vi} from 'vite-plus/test';

import {queryTableData} from '#/lib/tableQuery.ts';
import {beginTracking, signal} from '#/sandbox/signals.ts';
import {computeTableData} from '#/sandbox/tables.ts';
import {createTableSelections, readTableSelection} from '#/sandbox/tableSelection.ts';
import {MAX_ROW_IDS} from '#/schemas/tables.ts';
import type {TableQuery} from '#/schemas/tables.ts';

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

  test('captures reader changes under the run tracker without tracking later reads', async () => {
    const selections = createTableSelections();
    const invalidated = vi.fn();
    const tracking = beginTracking(invalidated);
    const snapshot = selections.capture('planets');
    tracking.end();

    const unrelated = signal(0);
    unrelated.get();
    unrelated.set(1);
    await Promise.resolve();
    expect(invalidated).not.toHaveBeenCalled();
    expect(selections.checkIsCurrent('planets', snapshot)).toBe(true);

    selections.set('planets', ['Mars'], 1);
    await Promise.resolve();
    expect(invalidated).toHaveBeenCalledExactlyOnceWith({
      timing: 'after-body',
      signals: [expect.any(Object)]
    });
    expect(selections.checkIsCurrent('planets', snapshot)).toBe(false);
    expect(selections.capture('planets')).toEqual({
      picked: {kind: 'rows', rowIds: ['Mars']},
      revision: 1
    });
    tracking.dispose();
  });

  test('ignores stale revisions, retains snapshot identity, and checks settlement without tracking', async () => {
    const {selections, bind} = createRecorded();
    const binding = bind(PLANETS, {select: 'many', key: 'name'});
    selections.set('planets', ['Earth'], 5);
    const invalidated = vi.fn();
    const tracking = beginTracking(invalidated);
    const snapshot = selections.capture('planets');
    tracking.end();
    const value = binding.value.get();

    selections.setMatch('planets', {search: '', filters: [], exceptRowIds: []}, 4);
    selections.set('planets', ['Mars'], 5);
    await Promise.resolve();
    expect(invalidated).not.toHaveBeenCalled();
    expect(selections.capture('planets')).toBe(snapshot);

    selections.set('planets', ['Earth'], 6);
    await Promise.resolve();
    expect(invalidated).toHaveBeenCalledTimes(1);
    expect(binding.value.get()).toBe(value);
    expect(selections.checkIsCurrent('planets', snapshot)).toBe(false);
    expect(snapshot.revision).toBe(5);
    const current = selections.capture('planets');
    const settled = vi.fn();
    const settlement = beginTracking(settled);
    expect(selections.checkIsCurrent('planets', current)).toBe(true);
    settlement.end();
    selections.set('planets', [], 7);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    tracking.dispose();
    settlement.dispose();
  });

  test('forgets captured-only cells on permanent drop and notebook pruning', async () => {
    const selections = createTableSelections();
    const empty = selections.capture('empty');
    const invalidated = vi.fn();
    const tracking = beginTracking(invalidated);
    expect(selections.capture('dropped')).toBe(empty);
    expect(selections.capture('pruned')).toBe(empty);
    tracking.end();

    selections.dropCells(['dropped']);
    selections.keepOnly(new Set(['empty']));
    selections.set('dropped', ['Mars'], 1);
    selections.set('pruned', ['Earth'], 1);
    await Promise.resolve();
    expect(invalidated).not.toHaveBeenCalled();
    selections.keepOnly(new Set());
    expect(selections.capture('dropped')).toBe(empty);
    expect(selections.capture('pruned')).toBe(empty);
    tracking.dispose();
  });

  test('binds native positions by canonical identity and keeps the latest explicit pick in one mode', () => {
    const selections = createTableSelections();
    const {data} = computeTableData(PLANETS);
    selections.bindNative('planets', data, {mode: 'many'});
    selections.set('planets', [JSON.stringify(['Mars', '2']), JSON.stringify(['Venus', '0'])], 1);
    expect(selections.readPicked('planets')).toEqual(new Set([0, 2]));

    const one = selections.bindNative('planets', data, {mode: 'one', key: 'name'});
    selections.set('planets', ['Mars', 'Venus'], 2);
    expect(selections.readPicked('planets')).toEqual(new Set([0]));
    expect(selections.capture('planets')).toEqual({
      picked: {kind: 'rows', rowIds: ['Venus']},
      revision: 2
    });
    one.dispose();
    expect(selections.readPicked('planets')).toBeUndefined();
  });

  test('resolves native matches and inclusions against new backing, pruning missing picks', () => {
    const {selections, dropped} = createRecorded();
    const match = {
      search: 'r',
      filters: [{column: 'moons', kind: 'range' as const, min: 1}],
      includeRowIds: ['Venus'],
      exceptRowIds: ['Mars']
    };
    selections.setMatch('planets', match, 3);
    selections.bindNative('planets', computeTableData(PLANETS).data, {mode: 'many', key: 'name'});
    expect(selections.readPicked('planets')).toEqual(new Set([0, 1]));

    const next = [PLANETS[1], {name: 'Jupiter', moons: 95}];
    selections.bindNative('planets', computeTableData(next).data, {mode: 'many', key: 'name'});
    expect(selections.readPicked('planets')).toEqual(new Set([0, 1]));
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'match',
      name: 'planets',
      match: {...match, includeRowIds: []},
      droppedCount: 1,
      revision: 3
    });
    selections.dropCells(['planets']);
    selections.bindNative('planets', computeTableData(next).data, {mode: 'many', key: 'name'});
    expect(selections.readPicked('planets')).toEqual(new Set());
  });

  test('stale native and signal disposers cannot remove a newer owner', () => {
    const {selections, bind} = createRecorded();
    const {data} = computeTableData(PLANETS);
    const oldSignal = bind(PLANETS, {select: 'many', key: 'name'});
    const oldNative = selections.bindNative('planets', data, {mode: 'many', key: 'name'});
    oldSignal.dispose();
    selections.set('planets', ['Mars'], 1);
    expect(selections.readPicked('planets')).toEqual(new Set([2]));

    const current = bind(PLANETS, {select: 'many', key: 'name'});
    oldNative.dispose();
    selections.set('planets', ['Earth'], 2);
    expect(current.value.get()).toEqual([PLANETS[1]]);
    expect(oldSignal.value.get()).toEqual([]);
    current.dispose();
    expect(selections.readPicked('planets')).toBeUndefined();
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
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'rows',
      name: 'planets',
      rowIds: ['Earth'],
      droppedCount: 1,
      revision: 3
    });
  });

  test('knows a row by all of its values without a key, so a changed value drops it', () => {
    const {selections, dropped, bind} = createRecorded();
    bind(PLANETS, {select: 'many'});
    selections.set('planets', [JSON.stringify(['Earth', '1'])], 1);
    const binding = bind([{name: 'Earth', moons: 2}], {select: 'many'});
    expect(binding.value.get()).toEqual([]);
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'rows',
      name: 'planets',
      rowIds: [],
      droppedCount: 1,
      revision: 1
    });
  });

  test('holds picks sent before the cell runs, for its first run', () => {
    const {selections, dropped, bind} = createRecorded();
    selections.set('planets', ['Mars'], 1);
    expect(bind(PLANETS, {select: 'many', key: 'name'}).value.get()).toEqual([PLANETS[2]]);
    expect(dropped).not.toHaveBeenCalled();
  });

  test('reports a pick the rows never had, which a reader may have made on a published table', () => {
    const {selections, dropped, bind} = createRecorded();
    const binding = bind(PLANETS, {select: 'many', key: 'name'});
    selections.set('planets', ['Mars', 'Pluto'], 2);
    expect(binding.value.get()).toEqual([PLANETS[2]]);
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'rows',
      name: 'planets',
      rowIds: ['Mars'],
      droppedCount: 1,
      revision: 2
    });
  });

  test('reports the extra picks a table of one pick drops, keeping the latest', () => {
    const {selections, dropped, bind} = createRecorded();
    const binding = bind(PLANETS, {select: 'one', key: 'name'});

    selections.set('planets', ['Venus', 'Mars'], 4);

    expect(binding.value.get()).toBe(PLANETS[2]);
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'rows',
      name: 'planets',
      rowIds: ['Mars'],
      droppedCount: 1,
      revision: 4
    });
  });

  test('keeps the newest selection across row and match messages', () => {
    const {selections, bind} = createRecorded();
    const binding = bind(PLANETS, {select: 'many', key: 'name'});
    const match = {search: '', filters: [], exceptRowIds: ['Venus']};

    selections.set('planets', ['Earth'], 5);
    selections.setMatch('planets', match, 4);
    expect(binding.value.get()).toEqual([PLANETS[1]]);

    selections.setMatch('planets', match, 6);
    selections.set('planets', ['Venus'], 5);
    selections.set('planets', ['Venus'], 6);
    expect(binding.value.get()).toEqual([PLANETS[1], PLANETS[2]]);

    selections.set('planets', [], 7);
    expect(binding.value.get()).toEqual([]);
  });

  test('picks every row a match keeps but the ones it names, and follows the match into new rows', () => {
    const {selections, dropped, bind} = createRecorded();
    const binding = bind(PLANETS, {select: 'many', key: 'name'});

    selections.setMatch('planets', {search: 'r', filters: [], exceptRowIds: ['Mars', 'Pluto']}, 1);
    expect(binding.value.get()).toEqual([PLANETS[1]]);
    expect([...(selections.readPicked('planets') ?? [])]).toEqual([1]);

    const next = [...PLANETS, {name: 'Jupiter', moons: 95}];
    expect(bind(next, {select: 'many', key: 'name'}).value.get()).toEqual([next[1], next[3]]);
    expect(dropped).not.toHaveBeenCalled();
  });

  test('unions outside inclusions with matched rows, deduplicates them, and lets exclusions win', () => {
    const {selections, dropped, bind} = createRecorded();
    const binding = bind(PLANETS, {select: 'many', key: 'name'});

    selections.setMatch(
      'planets',
      {
        search: 'r',
        filters: [],
        includeRowIds: ['Venus', 'Venus', 'Earth', 'Mars'],
        exceptRowIds: ['Mars']
      },
      4
    );

    expect(binding.value.get()).toEqual([PLANETS[0], PLANETS[1]]);
    expect(selections.readPicked('planets')).toEqual(new Set([0, 1]));
    expect(dropped).not.toHaveBeenCalled();
  });

  test('prunes missing inclusions once, keeps the match live for new rows, and reports its revision', () => {
    const {selections, dropped, bind} = createRecorded();
    const match = {
      search: 'r',
      filters: [],
      includeRowIds: ['Venus', 'Pluto', 'Pluto'],
      exceptRowIds: ['Mars']
    };
    selections.setMatch('planets', match, 5);

    expect(bind(PLANETS, {select: 'many', key: 'name'}).value.get()).toEqual([PLANETS[0], PLANETS[1]]);
    expect(dropped).toHaveBeenNthCalledWith(1, {
      kind: 'match',
      name: 'planets',
      match: {...match, includeRowIds: ['Venus']},
      droppedCount: 1,
      revision: 5
    });
    const next = [PLANETS[1], {name: 'Jupiter', moons: 95}];
    expect(bind(next, {select: 'many', key: 'name'}).value.get()).toEqual(next);
    expect(dropped).toHaveBeenNthCalledWith(2, {
      kind: 'match',
      name: 'planets',
      match: {...match, includeRowIds: []},
      droppedCount: 1,
      revision: 5
    });
    expect(bind(PLANETS, {select: 'many', key: 'name'}).value.get()).toEqual([PLANETS[1]]);
    expect(dropped).toHaveBeenCalledTimes(2);
    expect(match.includeRowIds).toEqual(['Venus', 'Pluto', 'Pluto']);
  });

  test('uses the whole row identity for inclusions without a key and prunes a changed row', () => {
    const {selections, dropped, bind} = createRecorded();
    const match = {
      search: 'r',
      filters: [],
      includeRowIds: [JSON.stringify(['Venus', '0'])],
      exceptRowIds: []
    };
    selections.setMatch('planets', match, 2);
    expect(bind(PLANETS, {select: 'many'}).value.get()).toEqual(PLANETS);

    const next = [{name: 'Venus', moons: 1}, PLANETS[1], PLANETS[2]];
    expect(bind(next, {select: 'many'}).value.get()).toEqual([PLANETS[1], PLANETS[2]]);
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'match',
      name: 'planets',
      match: {...match, includeRowIds: []},
      droppedCount: 1,
      revision: 2
    });
  });

  test('answers pages and pick counts from the match and its outside inclusions', () => {
    const {selections, bind} = createRecorded();
    bind(PLANETS, {select: 'many', key: 'name'});
    selections.setMatch(
      'planets',
      {search: 'r', filters: [], includeRowIds: ['Venus'], exceptRowIds: ['Mars']},
      2
    );
    const {data} = computeTableData(PLANETS);
    const query = {
      search: 'r',
      filters: [],
      sorting: [],
      pageIndex: 0,
      pageSize: 10,
      withPicks: true
    } satisfies TableQuery;

    expect(queryTableData(data, query, selections.readPicked('planets'))).toMatchObject({
      rows: [
        ['Earth', '1'],
        ['Mars', '2']
      ],
      pagePicked: [true, false],
      pickedCount: {kept: 1, total: 2}
    });
    expect(
      queryTableData(data, {...query, search: '', pageSize: 1}, selections.readPicked('planets'))
    ).toMatchObject({pagePicked: [true], pickedCount: {kept: 2, total: 2}});
  });

  test('keeps matched selections uncapped when reporting missing explicit inclusions', () => {
    const {selections, dropped, bind} = createRecorded();
    const rows = Array.from({length: MAX_ROW_IDS + 1}, (_, index) => ({name: `row-${index}`}));
    const binding = bind(rows, {select: 'many', key: 'name'});

    selections.setMatch(
      'planets',
      {search: '', filters: [], includeRowIds: ['missing'], exceptRowIds: []},
      1
    );

    expect(binding.value.get()).toEqual(rows);
    expect(selections.readPicked('planets')?.size).toBe(MAX_ROW_IDS + 1);
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'match',
      name: 'planets',
      match: {search: '', filters: [], includeRowIds: [], exceptRowIds: []},
      droppedCount: 1,
      revision: 1
    });
  });

  test('clears inclusions with explicit picks and reports the replacement revision on rerun', () => {
    const {selections, dropped, bind} = createRecorded();
    bind(PLANETS, {select: 'many', key: 'name'});
    selections.setMatch('planets', {search: 'r', filters: [], includeRowIds: ['Venus'], exceptRowIds: []}, 1);
    selections.set('planets', [], 2);
    expect(bind(PLANETS, {select: 'many', key: 'name'}).value.get()).toEqual([]);
    selections.set('planets', ['Mars'], 3);

    expect(bind([{name: 'Jupiter'}], {select: 'many', key: 'name'}).value.get()).toEqual([]);
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'rows',
      name: 'planets',
      rowIds: [],
      droppedCount: 1,
      revision: 3
    });
  });

  test('drops a match whose filter names a column the new rows lack to no picks, and tells the page, never picking every row', () => {
    const {selections, dropped, bind} = createRecorded();
    bind(PLANETS, {select: 'many', key: 'name'});
    selections.setMatch(
      'planets',
      {
        search: '',
        filters: [{column: 'moons', kind: 'range', min: 1}],
        includeRowIds: ['Venus'],
        exceptRowIds: []
      },
      2
    );

    const binding = bind([{name: 'Earth'}, {name: 'Jupiter'}], {select: 'many', key: 'name'});

    expect(binding.value.get()).toEqual([]);
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'rows',
      name: 'planets',
      rowIds: [],
      droppedCount: 3,
      revision: 2
    });
  });

  test('drops a match held for a table that runs again as one of one pick, and tells the page', () => {
    const {selections, dropped, bind} = createRecorded();
    selections.setMatch('planets', {search: '', filters: [], includeRowIds: ['Venus'], exceptRowIds: []}, 1);

    const binding = bind(PLANETS, {select: 'one', key: 'name'});

    expect(binding.value.get()).toBeUndefined();
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'rows',
      name: 'planets',
      rowIds: [],
      droppedCount: 1,
      revision: 1
    });
  });

  test('forgets the picks of a cell the notebook no longer has, though it never ran', () => {
    const {selections, bind} = createRecorded();
    selections.set('planets', ['Mars'], 1);

    selections.keepOnly(new Set(['other']));

    expect(bind(PLANETS, {select: 'many', key: 'name'}).value.get()).toEqual([]);
  });

  test('drops named cells permanently without forgetting another cell or retaining a resolved count', () => {
    const {selections, dropped, bind} = createRecorded();
    const oldBinding = bind(PLANETS, {select: 'many', key: 'name'});
    selections.setMatch('planets', {search: '', filters: [], exceptRowIds: []}, 1);
    selections.set('unrun', ['Venus'], 1);
    const {data} = computeTableData(PLANETS);
    const other = selections.bind('other', data, PLANETS, {mode: 'many', key: 'name'});
    selections.set('other', ['Earth'], 2);

    selections.dropCells(['planets', 'unrun']);

    expect(selections.readPicked('planets')).toBeUndefined();
    expect(other.value.get()).toEqual([PLANETS[1]]);
    expect(bind(PLANETS, {select: 'many', key: 'name'}).value.get()).toEqual([]);
    expect(selections.bind('unrun', data, PLANETS, {mode: 'many', key: 'name'}).value.get()).toEqual([]);
    selections.dropCells(['planets']);
    selections.setMatch('planets', {search: '', filters: [], exceptRowIds: []}, 3);
    expect(bind(PLANETS, {select: 'one', key: 'name'}).value.get()).toBeUndefined();
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'rows',
      name: 'planets',
      rowIds: [],
      droppedCount: 1,
      revision: 3
    });
    expect(oldBinding.value.get()).toEqual(PLANETS);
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

  test('prunes inclusions from an empty rerun while retaining the match for later rows', () => {
    const {selections, dropped, bind} = createRecorded();
    bind(PLANETS, {select: 'many', key: 'name'});
    const match = {search: 'r', filters: [], includeRowIds: ['Venus'], exceptRowIds: ['Mars']};
    selections.setMatch('planets', match, 7);

    expect(bind([], {select: 'many', key: 'name'}).value.get()).toEqual([]);
    expect(dropped).toHaveBeenCalledExactlyOnceWith({
      kind: 'match',
      name: 'planets',
      match: {...match, includeRowIds: []},
      droppedCount: 1,
      revision: 7
    });
    expect(bind(PLANETS, {select: 'many', key: 'name'}).value.get()).toEqual([PLANETS[1]]);
  });
});

/*
 * Helpers.
 */

/** A store of selections, with every report of dropped picks it made. */
function createRecorded() {
  const dropped = vi.fn<NonNullable<Parameters<typeof createTableSelections>[0]>>();
  const selections = createTableSelections(dropped);
  const bind = (rows: readonly Readonly<Record<string, unknown>>[], options: unknown) => {
    const {data} = computeTableData(rows);
    return selections.bind('planets', data, rows, readTableSelection(options, data));
  };
  return {selections, dropped, bind};
}
