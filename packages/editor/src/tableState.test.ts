import {expect, test} from 'vitest';

import {
  checkIsSettled,
  clampPage,
  computeHeaderPick,
  computeNextSorting,
  computeTableQuery,
  describeFilter,
  describeHiddenColumns,
  describeMatchedSelection,
  describeRows,
  describeSelection,
  FIRST_ASK,
  joinSentences,
  listActiveFilters,
  localizeNumberText,
  readQueryProblem,
  releaseKeptPicks,
  selectRange,
  toggleMatchRow,
  toggleRow
} from '#/tableState.ts';

/*
 * Constants.
 */

/** One past the most a search or a filter's text holds. */
const TOO_LONG = 'x'.repeat(1001);

/*
 * Tests.
 */

test('a chart projection requests pick annotations without normal table identities', () => {
  const projection = {tableId: 3, controlId: 4, bindingId: 'chart', only: [{series: 0, index: 2}]};
  const query = computeTableQuery(FIRST_ASK, undefined, 'en-US', projection);

  expect(query.pointProjection).toEqual(projection);
  expect(query.withPicks).toBe(true);
  expect(query.withRowIds).toBeUndefined();
});

test("a header's presses order its column ascending, then descending, then not at all", () => {
  const ascending = computeNextSorting([], 'mass', 'replace');
  const descending = computeNextSorting(ascending, 'mass', 'replace');

  expect(ascending).toEqual([{column: 'mass', isDescending: false}]);
  expect(descending).toEqual([{column: 'mass', isDescending: true}]);
  expect(computeNextSorting(descending, 'mass', 'replace')).toEqual([]);
  expect(computeNextSorting(ascending, 'name', 'add')).toEqual([
    {column: 'mass', isDescending: false},
    {column: 'name', isDescending: false}
  ]);
});

test('the header counts a match without enumerating row identities', () => {
  expect(computeHeaderPick(20_000, 20_000)).toBe('all');
  expect(computeHeaderPick(19_999, 20_000)).toBe('some');
  expect(computeHeaderPick(0, 20_000)).toBe('none');
  expect(describeMatchedSelection({kept: 19_999, total: 20_000})).toBe(
    '20,000 selected, 1 hidden by the filter'
  );
});

test('explicit match row changes add inclusions and exclusions without changing its filter', () => {
  const match = {search: 'x', filters: [], exceptRowIds: ['x1']};
  const excluded = toggleMatchRow(match, 'x2', 'unpick');
  expect(excluded).toEqual({...match, includeRowIds: [], exceptRowIds: ['x1', 'x2']});
  expect(toggleMatchRow(excluded, 'x1', 'pick')).toEqual({
    ...match,
    includeRowIds: ['x1'],
    exceptRowIds: ['x2']
  });
  expect(toggleMatchRow(match, 'outside', 'pick')).toEqual({
    ...match,
    includeRowIds: ['outside']
  });
  const included = toggleMatchRow(match, 'outside', 'pick');
  expect(toggleMatchRow(included, 'outside', 'unpick')).toEqual({
    ...match,
    includeRowIds: [],
    exceptRowIds: ['x1', 'outside']
  });
  expect(match.exceptRowIds).toEqual(['x1']);
});

test('the header lets go of only the rows a search or filter keeps, so a pick it hides stays picked', () => {
  const filtered = {search: 'a', filters: []};
  expect(releaseKeptPicks({rowIds: ['a', 'z', 'b']}, filtered, ['a', 'b'])).toEqual({
    kind: 'rows',
    rowIds: ['z']
  });
  const match = {search: 'x', filters: [], exceptRowIds: ['x1'], includeRowIds: ['a', 'z']};
  expect(releaseKeptPicks({rowIds: [], match}, filtered, ['a', 'b'])).toEqual({
    kind: 'match',
    match: {...match, includeRowIds: ['z'], exceptRowIds: ['x1', 'a', 'b']}
  });
  expect(releaseKeptPicks({rowIds: ['a', 'z']}, {search: '', filters: []}, ['a'])).toEqual({
    kind: 'rows',
    rowIds: []
  });
  expect(releaseKeptPicks({rowIds: ['a', 'z']}, filtered, undefined)).toEqual({kind: 'rows', rowIds: []});
});

test('a table of one pick holds the row picked last, which picking again keeps', () => {
  expect(toggleRow(['a'], 'b', 'one')).toEqual(['b']);
  expect(toggleRow(['a'], 'a', 'one')).toEqual(['a']);
  expect(toggleRow(['a'], 'b', 'many')).toEqual(['a', 'b']);
});

test("Shift picks the rows from the last one clicked, or lets them go when the target's picked", () => {
  const order = ['a', 'b', 'c', 'd'];

  expect(selectRange(['a'], order, 'b', 'd')).toEqual(['a', 'b', 'c', 'd']);
  expect(selectRange(['a', 'b', 'c', 'd'], order, 'b', 'd')).toEqual(['a']);
  expect(selectRange([], order, undefined, 'c')).toEqual(['c']);
});

test('a rerun that leaves fewer rows than the page moves the ask to the last page there is', () => {
  const third = {...FIRST_ASK, pageIndex: 2};

  expect(clampPage(third, 5)).toEqual({...third, pageIndex: 0});
  expect(clampPage(third, 15)).toEqual({...third, pageIndex: 1});
  expect(clampPage(third, 0)).toEqual({...third, pageIndex: 0});
  expect(clampPage(third, 25)).toBe(third);
});

test('a search or a filter past the runtime’s cap says so, as the runtime would drop it unanswered', () => {
  const search = computeTableQuery({...FIRST_ASK, search: TOO_LONG}, undefined, 'en-US');
  const filter = computeTableQuery(
    {...FIRST_ASK, filters: [{column: 'name', kind: 'text', contains: TOO_LONG}]},
    undefined,
    'en-US'
  );

  expect(readQueryProblem('planets', search)).toBe('A search holds at most 1,000 characters.');
  expect(readQueryProblem('planets', filter)).toBe('A filter holds at most 1,000 characters.');
  expect(readQueryProblem('planets', computeTableQuery(FIRST_ASK, undefined, 'en-US'))).toBeUndefined();
});

test("a number cell takes the reader's decimal mark and digits, and keeps every digit it wrote", () => {
  expect(localizeNumberText('1234.50', 'de-DE')).toBe('1234,50');
  expect(localizeNumberText('-12.5', 'ar-EG')).toBe('-١٢٫٥');
  expect(localizeNumberText('12.5 kg', 'de-DE')).toBe('12.5 kg');
});

test("a filter's marker says what it keeps", () => {
  expect(describeFilter({column: 'name', kind: 'text', contains: ' kep '})).toBe('name has “kep”');
  expect(describeFilter({column: 'year', kind: 'range', min: 2015, max: 2020})).toBe('year 2015 to 2020');
  expect(describeFilter({column: 'year', kind: 'range', min: undefined, max: 2020})).toBe('year ≤ 2020');
});

test('the footer counts the picks the filter hides, and the rows a page shows of those kept', () => {
  expect(describeSelection(['a', 'b'], ['a'])).toBe('2 selected, 1 hidden by the filter');
  expect(describeRows(23, 23, FIRST_ASK)).toBe('Rows 1–10 of 23.');
  expect(describeRows(3, 23, FIRST_ASK)).toBe('3 rows (23 in all).');
});

test("a search for a number as the reader's locale shows it finds the cell's own text", () => {
  const search = (text: string, locale: string): string =>
    computeTableQuery({...FIRST_ASK, search: text}, undefined, locale).search;

  expect(search('1234,5', 'de-DE')).toBe('1234.5');
  expect(search('١٢٫٥', 'ar-EG')).toBe('12.5');
  expect(search('mars, venus', 'de-DE')).toBe('mars, venus');
  expect(search('1234.5', 'en-US')).toBe('1234.5');
});

test('a text filter of spaces alone narrows nothing, so it settles as no filter', () => {
  const blank = [{column: 'name', kind: 'text' as const, contains: '  '}];

  expect(listActiveFilters(blank)).toEqual([]);
  expect(checkIsSettled({search: '', filters: blank}, FIRST_ASK)).toBe(true);
});

test("the footer's messages read as sentences, each with one full stop", () => {
  expect(joinSentences(['2 selected', '1 selected row is no longer in the table.', undefined, ''])).toBe(
    '2 selected. 1 selected row is no longer in the table.'
  );
});

test('a hidden column is counted in words, one alone and several with their digits grouped', () => {
  expect(describeHiddenColumns(1)).toBe('1 column hidden');
  expect(describeHiddenColumns(1200)).toBe('1,200 columns hidden');
});
