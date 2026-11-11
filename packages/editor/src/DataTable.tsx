import type {DisplayValue, TableMatch, TablePage, TableQuery} from '@typerionlabs/runtime';
import {
  Button,
  Checkbox,
  closeGlyph,
  Icon,
  IconButton,
  NativeButton,
  NativeIconButton,
  nextGlyph,
  NativeSelect,
  NumberField,
  Popover,
  PopoverTrigger,
  previousGlyph,
  Radio,
  RadioGroup,
  SearchField,
  sortAscendingGlyph,
  sortDescendingGlyph,
  TextField
} from '@typerionlabs/ui';
import {useEffect, useRef, useState} from 'react';
import type {ComponentProps, CSSProperties, KeyboardEvent, PointerEvent, ReactNode, RefObject} from 'react';

import type {TablePicks} from '#/runStates.ts';
import {
  checkIsFirstPage,
  checkIsPaged,
  checkIsSettled,
  clampPage,
  computeHeaderPick,
  computeNextSorting,
  computeTableChrome,
  computeTableQuery,
  describeDropped,
  describeFilter,
  describeMatchedSelection,
  describePage,
  describeRows,
  describeSelection,
  describeWidestSelection,
  FIRST_ASK,
  joinSentences,
  listActiveFilters,
  localizeNumberText,
  PAGE_SIZES,
  readQueryProblem,
  readReaderLocale,
  replaceFilter,
  selectRange,
  toggleMatchRow,
  toggleRow
} from '#/tableState.ts';
import type {TableAsk, TableDraft, TableFilter} from '#/tableState.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** Whether the runtime took a reader's picks, or refused them as past its caps. */
export type PickOutcome = 'sent' | 'refused';

export type TableDisplay = Extract<DisplayValue, {kind: 'table'}>;

/** Whether a press acts on its own row or column, or reaches from the last one, as Shift does. */
type PressReach = 'one' | 'add';

/** The page on screen, with the ask it answers, so the footer always says what the rows are. */
type ShownPage = {readonly page: TablePage; readonly ask: TableAsk; readonly picks?: TablePicks};

/** The runtime's word on an ask of a table: a page, or nothing. */
type Reply = {
  readonly ask: TableAsk;
  readonly tableId: number;
  readonly picks: TablePicks;
  readonly isAnswered: boolean;
};

/** What a table shows: a page and the ask it answers, the kept rows' identities, and how it stands. */
type TableView = ShownPage & {
  readonly keptIds: readonly string[] | undefined;
  readonly isBusy: boolean;
  readonly problem: string | undefined;
};

/** Whether a wide table holds its first column still as it scrolls, and where the column stays. */
type Freeze = {readonly isFrozen: boolean; readonly start: number};

/*
 * Constants.
 */

/** How long typing rests before a search or a filter is asked for, so each key doesn't send a query. */
const TYPING_REST_MS = 200;

/**
 * A table that scrolls sideways freezes its first column, so each row keeps its name in view, when that
 * column takes at most this share of the box. A wider one would leave too little to scroll.
 */
const AUTO_FREEZE_SHARE = 0.4;

const NO_FREEZE: Freeze = {isFrozen: false, start: 0};

/** Where a frozen first column of values stays, past the column of picks before it. */
const FROZEN_START_VAR = '--frozen-start';

const UNANSWERED = 'The table didn’t answer. Run its cell again.';

const PICKS_REFUSED = 'Too many rows to pick at once. Narrow the filter first.';

/*
 * Components.
 */

/**
 * A cell's table: a search over every column, a filter on each, an order on each header, and pages. The
 * runtime holds the whole table, so every change asks it for that page, and the rows shown stay until
 * the answer comes, so nothing jumps while it loads. A rerun with the same columns keeps the reader's
 * search, filters, order and page, and one with other columns starts afresh.
 */
export function DataTable(props: {
  cellName: string;
  table: TableDisplay;
  picks: TablePicks;
  /** Asks the runtime for a page of a cell's table. The same function across renders. */
  onQuery: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  onPick: (rowIds: readonly string[]) => PickOutcome;
  onMatch: (match: TableMatch) => PickOutcome;
}) {
  return <ShapedTable key={computeShapeKey(props.table)} {...props} />;
}

/** A table of one set of columns. A table a reader picks from has a box on each row. */
function ShapedTable({cellName, table, picks, onQuery, onPick, onMatch}: ComponentProps<typeof DataTable>) {
  const label = `Table of cell ${cellName}`;
  const columnLabels = computeColumnLabels(table.columns);
  const [ask, setAsk] = useState(FIRST_ASK);
  const [draft, setDraft] = useState<TableDraft>({search: '', filters: []});
  const [pickProblem, setPickProblem] = useState<string | undefined>(undefined);
  const chrome = computeTableChrome(table.rowCount, table.columns.length);
  const shown = useTablePage(cellName, table, ask, picks, onQuery, setAsk);
  const scrollRef = useRef<HTMLDivElement>(null);
  // A page's first row stands for the page, whose table a one-pick group draws afresh.
  const pageKey = shown.page.pageRowIds?.[0] ?? '';
  const freeze = useAutoFreeze(scrollRef, pageKey);
  // A search or a filter waits for typing to rest, and goes back to the first page.
  useEffect(() => {
    if (checkIsSettled(draft, ask)) {
      return undefined;
    }
    const timer = window.setTimeout(
      () =>
        setAsk(current => ({
          ...current,
          search: draft.search,
          filters: listActiveFilters(draft.filters),
          pageIndex: 0
        })),
      TYPING_REST_MS
    );
    return () => window.clearTimeout(timer);
  }, [draft, ask]);
  const setFilter = (column: string, filter: TableFilter | undefined): void =>
    setDraft(current => ({...current, filters: replaceFilter(current.filters, column, filter)}));
  // Removing a filter is one press, which asks at once.
  const removeFilter = (column: string): void => {
    const filters = replaceFilter(draft.filters, column, undefined);
    setDraft(current => ({...current, filters}));
    setAsk(current => ({...current, filters: listActiveFilters(filters), pageIndex: 0}));
  };
  const pick = (rowIds: readonly string[]): void =>
    setPickProblem(onPick(rowIds) === 'refused' ? PICKS_REFUSED : undefined);
  const match = (nextMatch: TableMatch): void =>
    setPickProblem(onMatch(nextMatch) === 'refused' ? PICKS_REFUSED : undefined);

  return (
    <div className={dataTable} role="group" aria-label={label}>
      {(chrome.isSearchShown || chrome.isFilterShown) && (
        <div className={toolbar}>
          {chrome.isSearchShown && (
            <SearchField
              label={`Search ${label}`}
              placeholder="Search"
              value={draft.search}
              onChange={search => setDraft(current => ({...current, search}))}
            />
          )}
          {chrome.isFilterShown && (
            <FilterPopover
              table={table}
              columnLabels={columnLabels}
              filters={draft.filters}
              onFilter={setFilter}
            />
          )}
          <FilterMarkers filters={ask.filters} columnLabels={columnLabels} onRemove={removeFilter} />
        </div>
      )}
      <div
        ref={scrollRef}
        className={tableScroll}
        aria-busy={shown.isBusy}
        style={{[FROZEN_START_VAR]: `${freeze.start}px`} as CSSProperties}
      >
        <PickGroup
          table={table}
          label={label}
          picks={picks}
          shownIds={shown.page.pageRowIds}
          pageKey={pageKey}
          onPick={pick}
        >
          <table className={tableStyle}>
            <TableHead
              table={table}
              columnLabels={columnLabels}
              ask={ask}
              picks={picks}
              keptIds={shown.keptIds}
              page={shown.page}
              isBusy={shown.isBusy}
              freeze={freeze}
              onSort={(column, reach) =>
                setAsk(current => ({
                  ...current,
                  sorting: computeNextSorting(current.sorting, column, reach === 'add' ? 'add' : 'replace'),
                  pageIndex: 0
                }))
              }
              onPick={pick}
              onMatch={match}
            />
            <TableRows
              table={table}
              page={shown.page}
              picks={picks}
              keptIds={shown.keptIds}
              isBusy={shown.isBusy}
              freeze={freeze}
              onPick={pick}
              onMatch={match}
            />
          </table>
        </PickGroup>
      </div>
      <TableFooter
        table={table}
        shown={shown}
        ask={ask}
        picks={picks}
        pickProblem={pickProblem}
        onAsk={setAsk}
        onPick={pick}
      />
    </div>
  );
}

/** A table of one pick holds its rows' radios in one group, so the arrow keys move the pick. */
function PickGroup({
  table,
  label,
  picks,
  shownIds,
  pageKey,
  onPick,
  children
}: {
  table: TableDisplay;
  label: string;
  picks: TablePicks;
  shownIds: readonly string[] | undefined;
  pageKey: string;
  onPick: (rowIds: readonly string[]) => void;
  children: ReactNode;
}) {
  if (table.selection?.mode !== 'one') {
    return children;
  }
  // A pick on another page leaves the group with no value, so its first radio keeps the tab stop.
  const [picked] = picks.rowIds;
  const shownPick = picked !== undefined && shownIds?.includes(picked) === true ? picked : undefined;
  return (
    // React Aria keeps the radio focused last as the tab stop, which another page doesn't show, so each
    // page draws a group of its own.
    <RadioGroup
      key={pageKey}
      label={`Selected row of ${label}`}
      isLabelHidden
      value={shownPick}
      onChange={rowId => onPick([rowId])}
    >
      {children}
    </RadioGroup>
  );
}

/** The headers: each sorts its column, and a table of many picks has a box that picks every kept row. */
function TableHead({
  table,
  columnLabels,
  ask,
  picks,
  keptIds,
  page,
  isBusy,
  freeze,
  onSort,
  onPick,
  onMatch
}: {
  table: TableDisplay;
  columnLabels: ReadonlyMap<string, string>;
  ask: TableAsk;
  picks: TablePicks;
  keptIds: readonly string[] | undefined;
  page: TablePage;
  isBusy: boolean;
  freeze: Freeze;
  onSort: (column: string, reach: PressReach) => void;
  onPick: (rowIds: readonly string[]) => void;
  onMatch: (match: TableMatch) => void;
}) {
  // Shift with a press adds its column to the order.
  const reach = usePressReach();
  const {selection} = table;
  const pickedCount = readKeptPickCount(picks, page, keptIds);
  const headerPick = computeHeaderPick(pickedCount, page.rowCount);
  return (
    <thead onPointerDownCapture={reach.note} onKeyDownCapture={reach.note}>
      <tr>
        {selection !== undefined && (
          <th
            scope="col"
            className={selectCell}
            data-select=""
            data-frozen={freeze.isFrozen ? 'select' : undefined}
          >
            {selection.mode === 'one' && <span className={srOnly}>Selected</span>}
            {selection.mode === 'many' && (
              <Checkbox
                isLabelHidden
                isSelected={headerPick === 'all'}
                isIndeterminate={headerPick === 'some'}
                isDisabled={isBusy || page.rowCount === 0}
                onChange={() => {
                  if (headerPick !== 'none') {
                    onPick([]);
                    return;
                  }
                  const query = computeTableQuery(ask, selection, readReaderLocale());
                  onMatch({search: query.search, filters: query.filters, exceptRowIds: []});
                }}
              >
                {headerPick === 'none' ? 'Select all rows' : 'Deselect all rows'}
              </Checkbox>
            )}
          </th>
        )}
        {table.columns.map((column, columnIndex) => (
          <SortHeader
            key={column.name}
            column={column}
            label={readColumnLabel(columnLabels, column.name)}
            sorting={ask.sorting}
            isFrozen={freeze.isFrozen && columnIndex === 0}
            onSort={() => onSort(column.name, reach.take())}
          />
        ))}
      </tr>
    </thead>
  );
}

function SortHeader({
  column,
  label,
  sorting,
  isFrozen,
  onSort
}: {
  column: TableDisplay['columns'][number];
  label: string;
  sorting: TableAsk['sorting'];
  isFrozen: boolean;
  onSort: () => void;
}) {
  const rank = sorting.findIndex(sort => sort.column === column.name);
  const direction = sorting[rank]?.isDescending === true ? 'descending' : 'ascending';
  // `aria-sort` belongs to the column that orders the table first. Under several, each says its rank.
  const mark = (
    <span className={sortMark} aria-hidden="true">
      <SortMark sorting={sorting} column={column.name} />
    </span>
  );
  return (
    <th
      scope="col"
      data-align={column.align}
      data-frozen={isFrozen ? 'edge' : undefined}
      aria-sort={rank === 0 ? direction : undefined}
    >
      <NativeButton variant="quiet" size="sm" className={sortButton} onPress={onSort}>
        {/* The mark sits on the side away from the values' edge, so the name lines up with them. */}
        {column.align === 'end' && mark}
        {label}
        {rank !== -1 && sorting.length > 1 && (
          <span className={srOnly}>{`, sort ${rank + 1}, ${direction}`}</span>
        )}
        {column.align === 'start' && mark}
      </NativeButton>
    </th>
  );
}

/**
 * One page of rows, each picked by the identity the runtime gave it and named by its key. A row of a
 * table of one pick is picked by a click anywhere on it.
 */
function TableRows({
  table,
  page,
  picks,
  keptIds,
  freeze,
  isBusy,
  onPick,
  onMatch
}: {
  table: TableDisplay;
  page: TablePage;
  picks: TablePicks;
  keptIds: readonly string[] | undefined;
  freeze: Freeze;
  isBusy: boolean;
  onPick: (rowIds: readonly string[]) => void;
  onMatch: (match: TableMatch) => void;
}) {
  const {selection} = table;
  const locale = readReaderLocale();
  // Shift with a click picks the rows from the last one clicked.
  const reach = usePressReach();
  const anchorRef = useRef<string | undefined>(undefined);
  const nameIndex = Math.max(
    0,
    table.columns.findIndex(column => column.name === selection?.key)
  );
  const pageIds = page.pageRowIds ?? [];
  const pickRow = (rowId: string): void => {
    if (selection === undefined) {
      return;
    }
    const anchor = anchorRef.current;
    anchorRef.current = rowId;
    const pressReach = reach.take();
    if (picks.match !== undefined) {
      const rowIndex = pageIds.indexOf(rowId);
      const action = readIsRowPicked(picks, page, rowIndex, rowId) ? 'unpick' : 'pick';
      if (pressReach === 'add') {
        const range = selectRange([], keptIds ?? pageIds, anchor, rowId);
        onMatch(range.reduce((match, id) => toggleMatchRow(match, id, action), picks.match));
        return;
      }
      onMatch(toggleMatchRow(picks.match, rowId, action));
      return;
    }
    onPick(
      pressReach === 'add' && selection.mode === 'many'
        ? selectRange(picks.rowIds, keptIds ?? pageIds, anchor, rowId)
        : toggleRow(picks.rowIds, rowId, selection.mode)
    );
  };
  return (
    <tbody
      onPointerDownCapture={reach.note}
      onKeyDownCapture={reach.note}
      // Shift with a click would select the page's text from the last click to this one.
      onMouseDown={event => {
        if (event.shiftKey) {
          event.preventDefault();
        }
      }}
    >
      {page.rows.map((row, rowIndex) => {
        const rowId = pageIds[rowIndex];
        const isPicked = readIsRowPicked(picks, page, rowIndex, rowId);
        const name = `Select ${row[nameIndex] ?? ''}`;
        return (
          // A page's rows have no identity the page can rely on, and every page replaces them all.
          <tr
            key={rowIndex}
            data-picked={isPicked}
            onClick={event => {
              // The radio picks its own row, and the click on it reaches the row too.
              const isOnRadio = event.target instanceof Element && event.target.closest('label') !== null;
              if (selection?.mode === 'one' && rowId !== undefined && !isPicked && !isOnRadio) {
                pickRow(rowId);
              }
            }}
          >
            {selection !== undefined && (
              <td className={selectCell} data-select="" data-frozen={freeze.isFrozen ? 'select' : undefined}>
                {rowId !== undefined && selection.mode === 'many' && (
                  <Checkbox
                    isLabelHidden
                    isSelected={isPicked}
                    isDisabled={isBusy}
                    onChange={() => pickRow(rowId)}
                  >
                    {name}
                  </Checkbox>
                )}
                {rowId !== undefined && selection.mode === 'one' && (
                  <Radio value={rowId} isLabelHidden>
                    {name}
                  </Radio>
                )}
              </td>
            )}
            {table.columns.map((column, columnIndex) => (
              <td
                key={column.name}
                data-align={column.align}
                data-frozen={freeze.isFrozen && columnIndex === 0 ? 'edge' : undefined}
              >
                {column.align === 'end'
                  ? localizeNumberText(row[columnIndex] ?? '', locale)
                  : row[columnIndex]}
              </td>
            ))}
          </tr>
        );
      })}
    </tbody>
  );
}

/** What the rows shown are of, the pages, the page size, and the picks with Clear. */
function TableFooter({
  table,
  shown,
  ask,
  picks,
  pickProblem,
  onAsk,
  onPick
}: {
  table: TableDisplay;
  shown: TableView;
  ask: TableAsk;
  picks: TablePicks;
  pickProblem: string | undefined;
  onAsk: (change: (current: TableAsk) => TableAsk) => void;
  onPick: (rowIds: readonly string[]) => void;
}) {
  const chrome = computeTableChrome(table.rowCount, table.columns.length);
  const {rowCount} = shown.page;
  const pageCount = Math.max(1, Math.ceil(rowCount / shown.ask.pageSize));
  const status = joinSentences([
    picks.match === undefined
      ? describeSelection(picks.rowIds, shown.keptIds)
      : describeMatchedSelection(shown.page.pickedCount),
    describeDropped(picks.dropped),
    pickProblem
  ]);
  return (
    <div className={footer}>
      <span role="status">{shown.problem ?? describeRows(rowCount, table.rowCount, shown.ask)}</span>
      {checkIsPaged(rowCount, shown.ask) && (
        <span className={pager}>
          <NativeIconButton
            size="sm"
            glyph={previousGlyph}
            label="Previous page"
            isDisabled={ask.pageIndex === 0}
            onPress={() => onAsk(current => ({...current, pageIndex: current.pageIndex - 1}))}
          />
          <span>{describePage(shown.ask.pageIndex, pageCount)}</span>
          <NativeIconButton
            size="sm"
            glyph={nextGlyph}
            label="Next page"
            isDisabled={ask.pageIndex + 1 >= pageCount}
            onPress={() => onAsk(current => ({...current, pageIndex: current.pageIndex + 1}))}
          />
        </span>
      )}
      {chrome.isPageSizeShown && (
        <span className={pageSize}>
          <NativeSelect
            label="Rows"
            value={String(ask.pageSize)}
            options={PAGE_SIZES.map(size => ({value: String(size), label: String(size)}))}
            onChange={value => onAsk(current => ({...current, pageSize: Number(value), pageIndex: 0}))}
          />
        </span>
      )}
      {table.selection !== undefined && (
        // The count and Clear keep their room with nothing picked, so a first pick never rewraps the
        // footer.
        <span className={pager}>
          <span className={steadyText}>
            <span role="status">{status}</span>
            <span className={steadySizer} aria-hidden="true">
              {describeWidestSelection(table.rowCount)}
            </span>
          </span>
          <span className={clearHolder} data-hidden={picks.match === undefined && picks.rowIds.length === 0}>
            <NativeButton size="sm" onPress={() => onPick([])}>
              Clear
            </NativeButton>
          </span>
        </span>
      )}
    </div>
  );
}

/** Each column's filter: the text it holds, or for a number column, a range. */
function FilterPopover({
  table,
  columnLabels,
  filters,
  onFilter
}: {
  table: TableDisplay;
  columnLabels: ReadonlyMap<string, string>;
  filters: readonly TableFilter[];
  onFilter: (column: string, filter: TableFilter | undefined) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  return (
    <PopoverTrigger
      onOpenChange={isOpen => {
        if (!isOpen) {
          commitTyping(listRef.current);
        }
      }}
    >
      <Button size="sm">Filter</Button>
      <Popover label="Filter the table's rows" placement="bottom start">
        <div className={filterList} ref={listRef}>
          {table.columns.map(column => {
            const filter = filters.find(existing => existing.column === column.name);
            const label = readColumnLabel(columnLabels, column.name);
            return column.align === 'end' ? (
              <RangeFilter
                key={column.name}
                column={column.name}
                label={label}
                filter={filter}
                onFilter={onFilter}
              />
            ) : (
              <TextField
                key={column.name}
                label={label}
                autoComplete="off"
                value={filter?.kind === 'text' ? filter.contains : ''}
                onChange={contains =>
                  onFilter(
                    column.name,
                    contains === '' ? undefined : {column: column.name, kind: 'text', contains}
                  )
                }
              />
            );
          })}
        </div>
      </Popover>
    </PopoverTrigger>
  );
}

/** A number column's filter: its rows between a least and a most, either open. */
function RangeFilter({
  column,
  label,
  filter,
  onFilter
}: {
  column: string;
  label: string;
  filter: TableFilter | undefined;
  onFilter: (column: string, filter: TableFilter | undefined) => void;
}) {
  const range = filter?.kind === 'range' ? filter : {min: undefined, max: undefined};
  const set = (min: number | undefined, max: number | undefined): void =>
    onFilter(column, min === undefined && max === undefined ? undefined : {column, kind: 'range', min, max});
  return (
    <fieldset className={rangeFilter}>
      <legend className={filterLegend}>{label}</legend>
      <NumberField label="At least" value={range.min} onChange={min => set(min, range.max)} />
      <NumberField label="At most" value={range.max} onChange={max => set(range.min, max)} />
    </fieldset>
  );
}

/** A sorted column's arrow, with its rank when several columns order the table. Empty when unsorted. */
function SortMark({sorting, column}: {sorting: TableAsk['sorting']; column: string}) {
  const rank = sorting.findIndex(sort => sort.column === column);
  const order = sorting[rank];
  if (order === undefined) {
    return undefined;
  }
  return (
    <>
      <Icon glyph={order.isDescending ? sortDescendingGlyph : sortAscendingGlyph} size="text" />
      {sorting.length > 1 && rank + 1}
    </>
  );
}

/** Which columns a filter narrows, each with the button that removes it. */
function FilterMarkers({
  filters,
  columnLabels,
  onRemove
}: {
  filters: readonly TableFilter[];
  columnLabels: ReadonlyMap<string, string>;
  onRemove: (column: string) => void;
}) {
  if (filters.length === 0) {
    return undefined;
  }
  return (
    // `display: contents` drops a list's role in some browsers, so it says its role itself.
    <ul className={markers} role="list" aria-label="Filters">
      {filters.map(filter => {
        const label = readColumnLabel(columnLabels, filter.column);
        return (
          <li key={filter.column} className={marker}>
            {describeFilter(filter, label)}
            <IconButton
              glyph={closeGlyph}
              label={`Remove the filter on ${label}`}
              variant="quiet"
              size="sm"
              onPress={() => onRemove(filter.column)}
            />
          </li>
        );
      })}
    </ul>
  );
}

/*
 * Styles.
 */

/** One column the table hugs, never wider than the output, where a wide table scrolls inside itself. */
const dataTable = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, max-content)',
  gap: 'table.gap',
  minWidth: 'none'
});

const toolbar = css({display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'table.gap'});

const markers = css({display: 'contents', listStyle: 'none'});

const marker = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'control.gap',
  paddingInlineStart: 'table.gap',
  fontSize: 'log',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'control'
});

const tableScroll = css({
  overflowX: 'auto',
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'control',
  '&[aria-busy="true"]': {opacity: 'busy'}
});

const tableStyle = css({
  // As wide as its box at least, which a footer wider than a narrow table sets.
  minWidth: 'fill',
  // Separate borders belong to their cells, so a frozen cell keeps its border as it stays put.
  borderCollapse: 'separate',
  borderSpacing: 'none',
  fontFamily: 'code',
  fontSize: 'log',
  whiteSpace: 'nowrap',
  fontVariantNumeric: 'tabular-nums',
  '& th, & td': {
    paddingBlock: 'table.block',
    paddingInline: 'table.inline',
    textAlign: 'start',
    borderBottomWidth: 'control',
    borderBottomStyle: 'solid',
    borderBottomColor: 'border'
  },
  '& th': {fontWeight: 'current', backgroundColor: 'code.bg'},
  // A header's button carries the cell's inline room, so its name lines up with the values under it.
  '& th[data-align]': {paddingInline: 'none'},
  '& [data-align="end"]': {textAlign: 'end'},
  '& tbody tr:last-child td': {borderBottomWidth: 'none'},
  // A tint over the cell's own fill, so a frozen cell stays opaque over the values scrolling under it.
  '& tr[data-picked="true"] td': {
    backgroundImage: 'linear-gradient(token(colors.picked), token(colors.picked))'
  },
  '& [data-frozen]': {position: 'sticky', zIndex: 1, insetInlineStart: `var(${FROZEN_START_VAR})`},
  '& td[data-frozen]': {backgroundColor: 'surface'},
  // The column of picks stays at the start, and the first column of values just past it.
  '& [data-frozen="select"]': {[FROZEN_START_VAR]: 'token(spacing.none)'},
  // A shadow rather than a border, so freezing a column never changes its width or moves the others.
  '& [data-frozen="edge"]': {
    boxShadow: 'inset calc(-1 * token(borderWidths.control)) 0 0 token(colors.border)'
  }
});

const selectCell = css({width: 'none'});

const srOnly = css({srOnly: true});

const sortButton = css({paddingInline: 'table.inline', gap: 'table.mark'});

/** Room for an arrow and a rank, held when unsorted, so sorting never widens a column. */
const sortMark = css({display: 'inline-flex', alignItems: 'center', minWidth: 'sortMark'});

const footer = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 'table.gap',
  fontSize: 'log',
  color: 'text.muted',
  fontVariantNumeric: 'tabular-nums'
});

const pager = css({display: 'inline-flex', alignItems: 'center', gap: 'control.gap'});

/** The menu's label sits beside it, as the footer's other words do. */
const pageSize = css({
  '& > *': {gridAutoFlow: 'column', alignItems: 'center', columnGap: 'control.gap'},
  '& label': {fontFamily: 'inherit', fontSize: 'inherit', color: 'inherit'}
});

/** A text as wide as its widest value, so nothing after it moves as it changes. */
const steadyText = css({display: 'inline-grid', '& > *': {gridArea: '1 / 1'}});

const steadySizer = css({visibility: 'hidden'});

/** Hidden, not removed, with nothing picked, so the footer keeps its size. */
const clearHolder = css({'&[data-hidden="true"]': {visibility: 'hidden'}});

const filterList = css({display: 'flex', flexDirection: 'column', gap: 'output.gap'});

const rangeFilter = css({display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 'control.gap'});

const filterLegend = css({fontSize: 'caption', color: 'text.muted'});

/*
 * Helpers.
 */

/** Blank headers need distinct reader labels without changing their query keys. */
function computeColumnLabels(columns: TableDisplay['columns']): ReadonlyMap<string, string> {
  const used = new Set<string>();
  for (const column of columns) {
    used.add(column.name.replace(/\s+/gu, ' ').trim());
  }
  const labels = new Map<string, string>();
  let position = 0;
  for (const column of columns) {
    position += 1;
    let label = column.name;
    if (label.trim() === '') {
      label = `Column ${position}`;
      while (used.has(label)) {
        label += ' (unnamed)';
      }
      used.add(label);
    }
    labels.set(column.name, label);
  }
  return labels;
}

function readColumnLabel(labels: ReadonlyMap<string, string>, column: string): string {
  const label = labels.get(column);
  if (label === undefined) {
    throw new Error(`This table has no column ${JSON.stringify(column)}.`);
  }
  return label;
}

/** A table's columns and how it's picked from. A rerun that changes them shows a new table. */
function computeShapeKey(table: TableDisplay): string {
  return JSON.stringify([table.columns, table.selection]);
}

function readKeptPickCount(
  picks: TablePicks,
  page: TablePage,
  keptIds: readonly string[] | undefined
): number {
  if (picks.match !== undefined || keptIds === undefined) {
    return page.pickedCount?.kept ?? 0;
  }
  const picked = new Set(picks.rowIds);
  return keptIds.reduce((count, rowId) => count + Number(picked.has(rowId)), 0);
}

function readIsRowPicked(
  picks: TablePicks,
  page: TablePage,
  rowIndex: number,
  rowId: string | undefined
): boolean {
  if (picks.match !== undefined) {
    return page.pagePicked?.[rowIndex] ?? false;
  }
  return rowId !== undefined && picks.rowIds.includes(rowId);
}

/**
 * The page to show for `ask`, which the display's own first page answers when it can, and the runtime
 * answers otherwise. The last answer stays while the next is asked for, even across a rerun, so a rerun
 * never flashes the unfiltered first page. An answer past the last page asks again for the last page.
 * @sideEffect Asks the runtime for pages.
 */
function useTablePage(
  cellName: string,
  table: TableDisplay,
  ask: TableAsk,
  picks: TablePicks,
  onQuery: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>,
  onClamp: (ask: TableAsk) => void
): TableView {
  const [reply, setReply] = useState<Reply | undefined>(undefined);
  const [answered, setAnswered] = useState<ShownPage | undefined>(undefined);
  const {selection, tableId} = table;
  const isOwnPage = picks.match === undefined && checkIsOwnPage(table, ask);
  const queryProblem = isOwnPage
    ? undefined
    : readQueryProblem(cellName, computeTableQuery(ask, selection, readReaderLocale()));
  useEffect(() => {
    if (isOwnPage || queryProblem !== undefined) {
      return undefined;
    }
    const request = {isCurrent: true};
    void onQuery(cellName, computeTableQuery(ask, selection, readReaderLocale())).then(answer => {
      if (request.isCurrent) {
        settleAnswer(answer, ask, picks, tableId, {onReply: setReply, onPage: setAnswered, onClamp});
      }
    });
    return () => {
      request.isCurrent = false;
    };
  }, [isOwnPage, queryProblem, ask, picks, selection, tableId, onQuery, onClamp, cellName]);
  return computeTableView(table, ask, picks, {isOwnPage, queryProblem, reply, answered});
}

/**
 * The display's first page answers the table as it stands, unless a table a reader picks from needs
 * every kept row's identity, which a page short of the whole table doesn't hold.
 */
function checkIsOwnPage(table: TableDisplay, ask: TableAsk): boolean {
  return checkIsFirstPage(ask) && (table.selection === undefined || table.rows.length === table.rowCount);
}

/**
 * Takes an answer to `ask` in: a page of this table shows, a page past its last asks for the last, and
 * nothing, or a page of a newer table whose display is on its way, ends the wait.
 * @sideEffect Calls `outcome`'s callbacks.
 */
function settleAnswer(
  answer: TablePage | undefined,
  ask: TableAsk,
  picks: TablePicks,
  tableId: number,
  outcome: {
    readonly onReply: (reply: Reply) => void;
    readonly onPage: (shown: ShownPage) => void;
    readonly onClamp: (ask: TableAsk) => void;
  }
): void {
  if (answer === undefined || answer.tableId !== tableId) {
    outcome.onReply({ask, picks, tableId, isAnswered: answer !== undefined});
    return;
  }
  const clamped = clampPage(ask, answer.rowCount);
  if (clamped !== ask) {
    outcome.onClamp(clamped);
    return;
  }
  outcome.onReply({ask, picks, tableId, isAnswered: true});
  outcome.onPage({page: answer, ask, picks});
}

/** What the table shows of `ask`, and whether it waits on the runtime or the runtime can't answer. */
function computeTableView(
  table: TableDisplay,
  ask: TableAsk,
  picks: TablePicks,
  state: {
    readonly isOwnPage: boolean;
    readonly queryProblem: string | undefined;
    readonly reply: Reply | undefined;
    readonly answered: ShownPage | undefined;
  }
): TableView {
  const {isOwnPage, queryProblem, reply, answered} = state;
  const ownPage = {
    rows: table.rows,
    rowCount: table.rowCount,
    tableId: table.tableId,
    pageRowIds: table.pageRowIds
  };
  const shown = readShownPage(isOwnPage, ask, ownPage, answered);
  const replied = readCurrentReply(reply, table.tableId, ask, picks);
  return {
    ...shown,
    keptIds: shown.page.rowIds ?? (isOwnPage ? table.pageRowIds : undefined),
    isBusy: checkIsWaiting(ask, picks, replied, answered, state),
    problem: queryProblem ?? readReplyProblem(replied)
  };
}

function readCurrentReply(
  reply: Reply | undefined,
  tableId: number,
  ask: TableAsk,
  picks: TablePicks
): Reply | undefined {
  if (reply === undefined || reply.tableId !== tableId) {
    return undefined;
  }
  return checkIsMatchingAsk(reply, ask, picks) ? reply : undefined;
}

function checkIsMatchingAsk(
  answer: Pick<ShownPage, 'ask' | 'picks'> | undefined,
  ask: TableAsk,
  picks: TablePicks
): boolean {
  return answer !== undefined && answer.ask === ask && answer.picks === picks;
}

/** A rerun that only renews the table keeps its last answer up quietly while it asks again. */
function checkIsWaiting(
  ask: TableAsk,
  picks: TablePicks,
  replied: Reply | undefined,
  answered: ShownPage | undefined,
  state: {readonly isOwnPage: boolean; readonly queryProblem: string | undefined}
): boolean {
  if (state.isOwnPage || state.queryProblem !== undefined) {
    return false;
  }
  return replied === undefined && !checkIsMatchingAsk(answered, ask, picks);
}

function readReplyProblem(reply: Reply | undefined): string | undefined {
  return reply?.isAnswered === false ? UNANSWERED : undefined;
}

/** The display's own page answers its own ask, and stands for the first page until an answer comes. */
function readShownPage(
  isOwnPage: boolean,
  ask: TableAsk,
  ownPage: TablePage,
  answered: ShownPage | undefined
): ShownPage {
  if (isOwnPage) {
    return {page: ownPage, ask};
  }
  return answered ?? {page: ownPage, ask: FIRST_ASK};
}

/**
 * Whether the press under way carries Shift, noted as it starts, since a press's own handler isn't given
 * its event. A press starts with a pointer down, or a Space or Enter, and its reach is read once.
 */
function usePressReach(): {
  readonly note: (event: PointerEvent | KeyboardEvent) => void;
  readonly take: () => PressReach;
} {
  const reachRef = useRef<PressReach>('one');
  return {
    note: event => {
      if ('key' in event && event.key !== ' ' && event.key !== 'Enter') {
        return;
      }
      reachRef.current = event.shiftKey ? 'add' : 'one';
    },
    take: () => {
      const reach = reachRef.current;
      reachRef.current = 'one';
      return reach;
    }
  };
}

/**
 * Commits a number typed in `list`, which a number field takes only as it loses focus, so closing the
 * filters with Escape keeps it as a text filter keeps its text.
 * @sideEffect Blurs the focused field.
 */
function commitTyping(list: HTMLElement | null): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && list?.contains(focused) === true) {
    focused.blur();
  }
}

/**
 * Whether the table in `scrollRef` scrolls sideways with a first column narrow enough to freeze, and
 * where that column starts, past the column of picks. Measured whenever the table or its box resizes,
 * and watched afresh for each `tableKey`, whose table may be a new element.
 * @sideEffect Watches the table's size.
 */
function useAutoFreeze(scrollRef: RefObject<HTMLDivElement | null>, tableKey: string): Freeze {
  const [freeze, setFreeze] = useState(NO_FREEZE);
  useEffect(() => {
    const box = scrollRef.current;
    const table = box?.querySelector('table');
    if (box === null || box === undefined || table === null || table === undefined) {
      return undefined;
    }
    const observer = new ResizeObserver(() => setFreeze(current => measureFreeze(box, table, current)));
    observer.observe(box);
    observer.observe(table);
    return () => observer.disconnect();
  }, [scrollRef, tableKey]);
  return freeze;
}

/** `current` while the measure still holds, so an unchanged table renders nothing again. */
function measureFreeze(box: HTMLElement, table: HTMLTableElement, current: Freeze): Freeze {
  const cells = [...(table.tHead?.rows[0]?.cells ?? [])];
  const first = cells[0];
  const firstValues = cells.find(cell => cell.dataset.select === undefined);
  if (first === undefined || firstValues === undefined) {
    return current;
  }
  const start = firstValues.offsetLeft - first.offsetLeft;
  const isFrozen =
    table.scrollWidth > box.clientWidth &&
    start + firstValues.offsetWidth <= box.clientWidth * AUTO_FREEZE_SHARE;
  return current.isFrozen === isFrozen && current.start === start ? current : {isFrozen, start};
}
