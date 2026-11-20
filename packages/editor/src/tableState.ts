/*
 * What a reader has asked a cell's table to show, and the rows they picked from it. The runtime holds the
 * whole table, so the search, filters, order and paging are a query it answers, and a row is known only
 * by the identity the runtime gave it.
 */

import {escapeRegExp} from '@typerionlabs/format/reg-exp';
import type {TableMatch, TablePage, TableQuery} from '@typerionlabs/runtime';
import {FIRST_PAGE_SIZE, hostMessageSchema, RUNTIME_CHANNEL} from '@typerionlabs/runtime/schemas';
import * as v from 'valibot';

/*
 * Types.
 */

export type TableFilter = TableQuery['filters'][number];

/** What the reader set: the search and filters, the order, and the page. */
export type TableAsk = {
  readonly search: string;
  readonly filters: readonly TableFilter[];
  readonly sorting: readonly TableQuery['sorting'][number][];
  readonly pageIndex: number;
  readonly pageSize: number;
};

/** The search and filters as typed, which the ask takes once typing rests. */
export type TableDraft = Pick<TableAsk, 'search' | 'filters'>;

type NumberMarks = {readonly decimal: string; readonly digits: string};

/*
 * Constants.
 */

export const PAGE_SIZES: readonly number[] = [5, 10, 25, 50, 100];

export const FIRST_ASK: TableAsk = {
  search: '',
  filters: [],
  sorting: [],
  pageIndex: 0,
  pageSize: FIRST_PAGE_SIZE
};

/** A table of this many rows reads at a glance, with nothing to search and nothing to page. */
const SMALL_TABLE_ROWS = 5;

/** A table of this many columns fits any screen, with nothing to narrow by column. */
const SMALL_TABLE_COLUMNS = 3;

/** A number as a cell's text holds it, which the reader's locale may write with another mark. */
const PLAIN_NUMBER = /^-?\d+(\.\d+)?(e[+-]\d+)?$/;

const LATIN_DIGITS = '0123456789';

/** A number with a decimal mark, which a locale's format writes with its own. */
const DECIMAL_SAMPLE = 1.5;

const numberMarks = new Map<string, NumberMarks>();

/*
 * Helpers.
 */

/** The page query includes identities for row picks and runtime counts for filter matches. */
export function computeTableQuery(
  ask: TableAsk,
  selectKey: {readonly key?: string} | undefined,
  locale: string,
  pointProjection?: TableQuery['pointProjection']
): TableQuery {
  return {
    search: readRawNumberSearch(ask.search, locale),
    filters: [...ask.filters],
    sorting: [...ask.sorting],
    pageIndex: ask.pageIndex,
    pageSize: ask.pageSize,
    withRowIds: selectKey === undefined ? undefined : {key: selectKey.key},
    withPicks: readWithPicks(selectKey, pointProjection),
    pointProjection
  };
}

function readWithPicks(
  selectKey: {readonly key?: string} | undefined,
  pointProjection: TableQuery['pointProjection']
): true | undefined {
  if (selectKey !== undefined || pointProjection !== undefined) {
    return true;
  }
  return undefined;
}

/**
 * What stops the runtime answering `query`, said to the reader, or `undefined` when it can answer. The
 * runtime refuses a query past its caps without a word, so the table checks first.
 */
export function readQueryProblem(cellName: string, query: TableQuery): string | undefined {
  const parsed = v.safeParse(hostMessageSchema, {
    channel: RUNTIME_CHANNEL,
    type: 'query-table',
    requestId: 0,
    cellName,
    query
  });
  if (parsed.success) {
    return undefined;
  }
  const [issue] = parsed.issues;
  const field = issue.path?.find(item => item.key === 'search' || item.key === 'filters')?.key;
  if (field === undefined) {
    return 'The table can’t answer that.';
  }
  const what = field === 'search' ? 'search' : 'filter';
  return typeof issue.requirement === 'number'
    ? `A ${what} holds at most ${formatCount(issue.requirement)} characters.`
    : `This ${what} is too long.`;
}

/** Whether the display's own first page answers `ask`, so nothing need be asked. */
export function checkIsFirstPage(ask: TableAsk): boolean {
  return (
    ask.search === '' &&
    ask.filters.length === 0 &&
    ask.sorting.length === 0 &&
    ask.pageIndex === 0 &&
    ask.pageSize === FIRST_PAGE_SIZE
  );
}

/**
 * `ask` on a page that holds rows of `rowCount`, as after a rerun left fewer rows than the page it was
 * on, or `ask` itself when its page still does.
 */
export function clampPage(ask: TableAsk, rowCount: number): TableAsk {
  const lastPageIndex = Math.max(0, Math.ceil(rowCount / ask.pageSize) - 1);
  return ask.pageIndex > lastPageIndex ? {...ask, pageIndex: lastPageIndex} : ask;
}

/** Whether `draft` is what `ask` already asks for, so there's nothing to settle. */
export function checkIsSettled(draft: TableDraft, ask: TableAsk): boolean {
  return (
    draft.search === ask.search &&
    JSON.stringify(listActiveFilters(draft.filters)) === JSON.stringify(ask.filters)
  );
}

/** The filters that narrow anything: a text filter of spaces alone keeps every row, so it isn't one. */
export function listActiveFilters(filters: readonly TableFilter[]): readonly TableFilter[] {
  return filters.filter(filter => filter.kind !== 'text' || filter.contains.trim() !== '');
}

/**
 * The footer's messages as one text. Each is a sentence, given its full stop when it has none, so a
 * message that ends with its own never gets two.
 */
export function joinSentences(parts: readonly (string | undefined)[]): string {
  return parts
    .filter(part => part !== undefined && part !== '')
    .map(part => (part?.endsWith('.') === true ? part : `${part ?? ''}.`))
    .join(' ');
}

/**
 * The order after a press on `column`'s header: ascending, then descending, then none. With `add`, the
 * column joins the order set, as Shift does, and otherwise it alone orders the table.
 */
export function computeNextSorting(
  sorting: TableAsk['sorting'],
  column: string,
  reach: 'replace' | 'add'
): TableAsk['sorting'] {
  const current = sorting.find(sort => sort.column === column);
  const others = reach === 'add' ? sorting.filter(sort => sort.column !== column) : [];
  if (current === undefined) {
    return [...others, {column, isDescending: false}];
  }
  if (!current.isDescending) {
    return reach === 'add'
      ? sorting.map(sort => (sort.column === column ? {column, isDescending: true} : sort))
      : [{column, isDescending: true}];
  }
  return others;
}

export function replaceFilter(
  filters: readonly TableFilter[],
  column: string,
  filter: TableFilter | undefined
): readonly TableFilter[] {
  const others = filters.filter(existing => existing.column !== column);
  return filter === undefined ? others : [...others, filter];
}

/** A marker's label can differ from the raw column key sent in the query. */
export function describeFilter(filter: TableFilter, columnLabel = filter.column): string {
  if (filter.kind === 'text') {
    return `${columnLabel} has “${filter.contains.trim()}”`;
  }
  const {min, max} = filter;
  if (min !== undefined && max !== undefined) {
    return `${columnLabel} ${formatNumber(min)} to ${formatNumber(max)}`;
  }
  if (max !== undefined) {
    return `${columnLabel} ≤ ${formatNumber(max)}`;
  }
  return min === undefined ? columnLabel : `${columnLabel} ≥ ${formatNumber(min)}`;
}

/** One row picked or let go. A table of one pick holds the row picked last, which a pick never lets go. */
export function toggleRow(picked: readonly string[], rowId: string, mode: 'one' | 'many'): readonly string[] {
  if (mode === 'one') {
    return [rowId];
  }
  return picked.includes(rowId) ? picked.filter(id => id !== rowId) : [...picked, rowId];
}

/**
 * Shift and a click: every row from `anchor` to `target`, in the order the reader sees them, takes the
 * state the target's own click gives it. With no anchor among those rows, only the target turns.
 */
export function selectRange(
  picked: readonly string[],
  order: readonly string[],
  anchor: string | undefined,
  target: string
): readonly string[] {
  const from = anchor === undefined ? -1 : order.indexOf(anchor);
  const to = order.indexOf(target);
  if (from === -1 || to === -1) {
    return toggleRow(picked, target, 'many');
  }
  const range = new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1));
  if (picked.includes(target)) {
    return picked.filter(id => !range.has(id));
  }
  return [...picked, ...[...range].filter(id => !picked.includes(id))];
}

export function computeHeaderPick(pickedCount: number, rowCount: number): 'all' | 'some' | 'none' {
  if (pickedCount === 0) {
    return 'none';
  }
  return pickedCount === rowCount ? 'all' : 'some';
}

/** What the footer says of the picks: "3 selected", and how many the filter hides. Empty with none. */
export function describeSelection(picked: readonly string[], keptIds: readonly string[] | undefined): string {
  if (picked.length === 0) {
    return '';
  }
  const kept = new Set(keptIds ?? picked);
  const hiddenCount = picked.filter(id => !kept.has(id)).length;
  const hidden = hiddenCount === 0 ? '' : `, ${formatCount(hiddenCount)} hidden by the filter`;
  return `${formatCount(picked.length)} selected${hidden}`;
}

/** A matched selection's count comes from the runtime, not a capped list of identities. */
export function describeMatchedSelection(count: TablePage['pickedCount']): string {
  if (count === undefined || count.total === 0) {
    return '';
  }
  const hiddenCount = count.total - count.kept;
  const hidden = hiddenCount === 0 ? '' : `, ${formatCount(hiddenCount)} hidden by the filter`;
  return `${formatCount(count.total)} selected${hidden}`;
}

/** Explicit row changes preserve the match and keep inclusions separate from exclusions. */
export function toggleMatchRow(match: TableMatch, rowId: string, action: 'pick' | 'unpick'): TableMatch {
  const included = (match.includeRowIds ?? []).filter(id => id !== rowId);
  const excluded = match.exceptRowIds.filter(id => id !== rowId);
  if (action === 'pick') {
    return {...match, includeRowIds: [...included, rowId], exceptRowIds: excluded};
  }
  return {...match, includeRowIds: included, exceptRowIds: [...excluded, rowId]};
}

/**
 * What the header's checkbox leaves picked as it lets go: every pick but the rows a search or filter
 * keeps, so a pick it hides stays picked. With neither, or without the kept rows to hand, it lets go of
 * every pick.
 */
export function releaseKeptPicks(
  picks: {readonly rowIds: readonly string[]; readonly match?: TableMatch},
  ask: TableDraft,
  keptIds: readonly string[] | undefined
):
  | {readonly kind: 'rows'; readonly rowIds: readonly string[]}
  | {readonly kind: 'match'; readonly match: TableMatch} {
  const isNarrowed = ask.search.trim() !== '' || ask.filters.length > 0;
  if (!isNarrowed || keptIds === undefined) {
    return {kind: 'rows', rowIds: []};
  }
  const kept = new Set(keptIds);
  if (picks.match === undefined) {
    return {kind: 'rows', rowIds: picks.rowIds.filter(rowId => !kept.has(rowId))};
  }
  const excepted = picks.match.exceptRowIds.filter(rowId => !kept.has(rowId));
  const included = (picks.match.includeRowIds ?? []).filter(rowId => !kept.has(rowId));
  return {
    kind: 'match',
    match: {...picks.match, includeRowIds: included, exceptRowIds: [...excepted, ...keptIds]}
  };
}

/** The widest the footer's count of picks gets for a table of `rowCount`, which it keeps room for. */
export function describeWidestSelection(rowCount: number): string {
  return `${formatCount(rowCount)} selected`;
}

/** What the footer says when a rerun's rows no longer hold some picks. Empty with none. */
export function describeDropped(droppedCount: number): string {
  if (droppedCount === 0) {
    return '';
  }
  return droppedCount === 1
    ? '1 selected row is no longer in the table.'
    : `${formatCount(droppedCount)} selected rows are no longer in the table.`;
}

/** How many columns the reader hid, as the marker that shows them all again says. */
export function describeHiddenColumns(hiddenCount: number): string {
  return hiddenCount === 1 ? '1 column hidden' : `${formatCount(hiddenCount)} columns hidden`;
}

/** What the footer says of the rows: which ones show, of how many, and how many were kept. */
export function describeRows(rowCount: number, totalCount: number, ask: TableAsk): string {
  if (totalCount === 0) {
    return 'No rows.';
  }
  if (rowCount === 0) {
    return 'No rows match.';
  }
  const kept = rowCount === totalCount ? '' : ` (${formatCount(totalCount)} in all)`;
  if (!checkIsPaged(rowCount, ask)) {
    return `${formatCount(rowCount)} ${rowCount === 1 ? 'row' : 'rows'}${kept}.`;
  }
  const first = ask.pageIndex * ask.pageSize + 1;
  const last = Math.min(rowCount, (ask.pageIndex + 1) * ask.pageSize);
  return `Rows ${formatCount(first)}–${formatCount(last)} of ${formatCount(rowCount)}${kept}.`;
}

export function describePage(pageIndex: number, pageCount: number): string {
  return `Page ${formatCount(pageIndex + 1)} of ${formatCount(pageCount)}`;
}

export function checkIsPaged(rowCount: number, ask: TableAsk): boolean {
  return rowCount > ask.pageSize || ask.pageIndex > 0;
}

/**
 * Which of a table's controls show, by its size, so a small table reads as the few values it holds. The
 * rule reads the table's total rows, never what a filter kept, so no control vanishes in use.
 */
export function computeTableChrome(
  totalCount: number,
  columnCount: number
): {readonly isSearchShown: boolean; readonly isColumnMenuShown: boolean; readonly isPageSizeShown: boolean} {
  const isLong = totalCount > SMALL_TABLE_ROWS;
  return {
    isSearchShown: isLong,
    isColumnMenuShown: isLong || columnCount > SMALL_TABLE_COLUMNS,
    isPageSizeShown: isLong
  };
}

/**
 * A number cell's text with `locale`'s decimal mark and digits, `1234,5` in `de-DE`, keeping every digit
 * the cell wrote. Any other text stays as it is.
 */
export function localizeNumberText(text: string, locale: string): string {
  if (!PLAIN_NUMBER.test(text)) {
    return text;
  }
  const {decimal, digits} = readNumberMarks(locale);
  const marked = decimal === '.' ? text : text.replace('.', decimal);
  return digits === LATIN_DIGITS ? marked : marked.replace(/\d/g, digit => digits[Number(digit)] ?? digit);
}

export function readReaderLocale(): string {
  return new Intl.NumberFormat().resolvedOptions().locale;
}

/** `locale`'s decimal mark and its ten digits, read once per locale, since a page reads them per cell. */
function readNumberMarks(locale: string): NumberMarks {
  const known = numberMarks.get(locale);
  if (known !== undefined) {
    return known;
  }
  const format = new Intl.NumberFormat(locale, {useGrouping: false});
  const marks = {
    decimal: format.formatToParts(DECIMAL_SAMPLE).find(part => part.type === 'decimal')?.value ?? '.',
    digits: Array.from({length: LATIN_DIGITS.length}, (_, digit) => format.format(digit)).join('')
  };
  numberMarks.set(locale, marks);
  return marks;
}

/**
 * A search for a number as the table shows it, `1234,5` in `de-DE`, as the cell's own text holds it,
 * `1234.5`, which is what the runtime searches. Any other search goes as typed.
 */
function readRawNumberSearch(search: string, locale: string): string {
  const {decimal, digits} = readNumberMarks(locale);
  const latin = search.replace(/./gu, character => {
    const digit = digits.indexOf(character);
    return digit === -1 ? character : String(digit);
  });
  const shownNumber = new RegExp(`^-?\\d*(${escapeRegExp(decimal)}\\d*)?$`, 'u');
  return shownNumber.test(latin) ? latin.replace(decimal, '.') : search;
}

function formatCount(count: number): string {
  return count.toLocaleString();
}

function formatNumber(value: number): string {
  return localizeNumberText(String(value), readReaderLocale());
}
