import {formatDisplayNumberText} from '@typerionlabs/format/numbers';
import type {NumberPrecision} from '@typerionlabs/format/numbers';
import type {DisplayValue, TableMatch, TablePage, TableQuery} from '@typerionlabs/runtime';
import {
  Button,
  Checkbox,
  closeGlyph,
  DisclosureButton,
  Icon,
  IconButton,
  NativeButton,
  NativeIconButton,
  nextGlyph,
  NativeSelect,
  previousGlyph,
  Radio,
  RadioGroup,
  SearchField,
  sortAscendingGlyph,
  sortDescendingGlyph
} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useId, useRef, useState} from 'react';
import type {ComponentProps, CSSProperties, KeyboardEvent, PointerEvent, ReactNode} from 'react';

import {ColumnPanel} from '#/ColumnPanel.tsx';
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
  describeHiddenColumns,
  describePage,
  describeRows,
  describeSelection,
  describeWidestSelection,
  FIRST_ASK,
  joinSentences,
  listActiveFilters,
  PAGE_SIZES,
  readQueryProblem,
  readReaderLocale,
  replaceFilter,
  selectRange,
  toggleMatchRow,
  releaseKeptPicks,
  toggleRow
} from '#/tableState.ts';
import type {TableAsk, TableDraft, TableFilter} from '#/tableState.ts';
import {useTableFreeze} from '#/useTableFreeze.ts';
import type {TableFreeze} from '#/useTableFreeze.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** Whether the runtime took a reader's picks, or refused them as past its caps. */
export type PickOutcome = 'sent' | 'refused';

export type TableDisplay = Extract<DisplayValue, {kind: 'table'}>;

/** Whether a press acts on its own row or column, or reaches from the last one, as Shift does. */
type PressReach = 'one' | 'add';

/** A table's column options: the one open, the columns shown, and the reader's changes to them. */
type ColumnOptions = {
  readonly panelId: string;
  readonly shown: readonly ShownColumn[];
  readonly hiddenCount: number;
  readonly open: TableDisplay['columns'][number] | undefined;
  readonly toggle: (columnName: string) => void;
  readonly close: () => void;
  readonly hide: (columnName: string) => void;
  readonly showAll: () => void;
  readonly computeTriggerId: (columnName: string) => string;
  readonly label: string;
};

/** A column the reader hasn't hidden, with its place in each row. */
type ShownColumn = {readonly column: TableDisplay['columns'][number]; readonly index: number};

/** The page on screen, with the ask it answers, so the footer always says what the rows are. */
type ShownPage = {
  readonly page: TablePage;
  readonly ask: TableAsk;
  readonly picks?: TablePicks;
  readonly currency?: string;
};

/** The runtime's word on an ask of a table: a page, or nothing. */
type Reply = {
  readonly ask: TableAsk;
  readonly tableId: number;
  readonly picks: TablePicks;
  readonly currency?: string;
  readonly isAnswered: boolean;
};

/** What a table shows: a page and the ask it answers, the kept rows' identities, and how it stands. */
type TableView = ShownPage & {
  readonly keptIds: readonly string[] | undefined;
  readonly isBusy: boolean;
  /** Pending pages reject old row identities without interrupting keyboard focus. */
  readonly isPickUnavailable: boolean;
  readonly problem: string | undefined;
};

type FrozenCell = {readonly 'data-frozen'?: 'inner' | 'edge'; readonly style?: CSSProperties};

/*
 * Constants.
 */

/** How long typing rests before a search or a filter is asked for, so each key doesn't send a query. */
const TYPING_REST_MS = 200;

const NO_HIDDEN: ReadonlySet<string> = new Set();

/** Where a frozen column of values stays. */
const FROZEN_START_VAR = '--frozen-start';

const TABLE_COLUMN_COUNT_VAR = '--table-value-columns';

/** A phone's value columns give the selection column its width back without moving their header labels. */
const SELECTABLE_START_PADDING = `max(0px, calc(token(spacing.table.inline) - token(sizes.touchTarget) / var(${TABLE_COLUMN_COUNT_VAR})))`;

const UNANSWERED = 'The table didn’t answer. Run its cell again.';

const PICKS_REFUSED = 'Too many rows to pick at once. Narrow the filter first.';

const SORT_REACH = {one: 'replace', add: 'add'} as const;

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
  numberPrecision?: NumberPrecision;
  /** Content shown beside the search field, even when the table is too small to search. */
  besideSearch?: ReactNode;
  pickSource?: {
    readonly mode: 'one' | 'many';
    readonly pointProjection: NonNullable<TableQuery['pointProjection']>;
  };
  /** Asks the runtime for a page of a cell's table. The same function across renders. */
  onQuery: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  onPick: (rowIds: readonly string[]) => PickOutcome;
  onMatch: (match: TableMatch) => PickOutcome;
}) {
  return (
    <ShapedTable key={JSON.stringify([computeShapeKey(props.table), props.pickSource?.mode])} {...props} />
  );
}

/** A table of one set of columns. A table a reader picks from has a box on each row. */
function ShapedTable({
  cellName,
  table,
  picks,
  numberPrecision,
  besideSearch,
  pickSource,
  onQuery,
  onPick,
  onMatch
}: ComponentProps<typeof DataTable>) {
  const label = `Table of cell ${cellName}`;
  const columnLabels = computeColumnLabels(table.columns);
  const [ask, setAsk] = useState(FIRST_ASK);
  const [draft, setDraft] = useTableDraft(ask, setAsk);
  const [pickProblem, setPickProblem] = useState<string | undefined>(undefined);
  const chrome = computeTableChrome(table.rowCount, table.columns.length);
  const selectionMode = pickSource?.mode;
  const shown = useTablePage(cellName, table, ask, picks, onQuery, setAsk, pickSource?.pointProjection);
  const scrollRef = useRef<HTMLDivElement>(null);
  // A page's first row stands for the page, whose table a one-pick group draws afresh.
  const pageKey = shown.page.pageRowIds?.[0] ?? '';
  const setFilter = (column: string, filter: TableFilter | undefined): void =>
    setDraft(current => ({...current, filters: replaceFilter(current.filters, column, filter)}));
  // Removing a filter is one press, which asks at once.
  const removeFilter = (column: string): void => {
    const filters = replaceFilter(draft.filters, column, undefined);
    setDraft(current => ({...current, filters}));
    setAsk(current => ({...current, filters: listActiveFilters(filters), pageIndex: 0}));
  };
  const pick = (rowIds: readonly string[]): void => {
    const outcome = onPick(rowIds);
    setPickProblem(describePickOutcome(outcome));
  };
  const match = (nextMatch: TableMatch): void => {
    const outcome = onMatch(nextMatch);
    setPickProblem(describePickOutcome(outcome));
  };
  const sort = (column: string, reach: PressReach): void => {
    const mode = SORT_REACH[reach];
    setAsk(current => ({
      ...current,
      sorting: computeNextSorting(current.sorting, column, mode),
      pageIndex: 0
    }));
  };
  const pickAll = (): void => {
    if (shown.page.rowPoints === undefined) {
      setPickProblem(PICKS_REFUSED);
      return;
    }
    pick(shown.page.rowPoints.map(pointId));
  };
  const isToolbarShown = checkIsToolbarShown(chrome, besideSearch);
  const options = useColumnOptions(table, label);
  const freeze = useTableFreeze(scrollRef, options.shown, pageKey);

  return (
    <div className={dataTable} role="group" aria-label={label}>
      {isToolbarShown && (
        <div className={toolbar}>
          {chrome.isSearchShown && (
            <SearchField
              label={`Search ${label}`}
              placeholder="Search"
              value={draft.search}
              onChange={search => setDraft(current => ({...current, search}))}
            />
          )}
          {besideSearch}
          <FilterMarkers
            filters={ask.filters}
            columnLabels={columnLabels}
            hiddenCount={options.hiddenCount}
            onRemove={removeFilter}
            onShowAll={options.showAll}
          />
        </div>
      )}
      <OpenColumnPanel
        options={options}
        columnLabels={columnLabels}
        filters={draft.filters}
        freeze={freeze}
        onFilter={setFilter}
      />
      <div ref={scrollRef} className={tableScroll} aria-busy={shown.isBusy}>
        <PickGroup
          table={table}
          selectionMode={selectionMode}
          isReadOnly={shown.isPickUnavailable}
          label={label}
          picks={picks}
          shownIds={shown.page.pageRowIds}
          pageKey={pageKey}
          onPick={pick}
        >
          <table
            className={tableStyle}
            style={{[TABLE_COLUMN_COUNT_VAR]: Math.max(1, freeze.columns.length)} as CSSProperties}
          >
            <TableHead
              table={table}
              columns={freeze.columns}
              options={chrome.isColumnMenuShown ? {...options, filters: draft.filters} : undefined}
              selectionMode={selectionMode}
              columnLabels={columnLabels}
              ask={ask}
              picks={picks}
              keptIds={shown.keptIds}
              page={shown.page}
              isBusy={shown.isPickUnavailable}
              freeze={freeze}
              onSort={sort}
              onPick={pick}
              onMatch={match}
              onPickAll={pickAll}
            />
            <TableRows
              table={table}
              columns={freeze.columns}
              numberPrecision={numberPrecision}
              selectionMode={selectionMode}
              page={shown.page}
              picks={picks}
              keptIds={shown.keptIds}
              isBusy={shown.isPickUnavailable}
              freeze={freeze}
              onPick={pick}
              onMatch={match}
            />
          </table>
        </PickGroup>
      </div>
      <TableFooter
        table={table}
        externalPicks={pickSource !== undefined}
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

/** The open column's options, keyed by the column so each opens fresh, or nothing while none is open. */
function OpenColumnPanel({
  options,
  columnLabels,
  filters,
  freeze,
  onFilter
}: {
  options: ColumnOptions;
  columnLabels: ReadonlyMap<string, string>;
  filters: readonly TableFilter[];
  freeze: TableFreeze;
  onFilter: (column: string, filter: TableFilter | undefined) => void;
}) {
  const column = options.open;
  if (column === undefined) {
    return undefined;
  }
  return (
    <ColumnPanel
      key={column.name}
      id={options.panelId}
      column={column}
      label={readColumnLabel(columnLabels, column.name)}
      filter={filters.find(filter => filter.column === column.name)}
      canHide={options.shown.length > 1}
      isFrozen={freeze.frozen.includes(column.name)}
      onFreeze={placement => freeze.setPlacement(column.name, placement)}
      onFilter={onFilter}
      onHide={() => options.hide(column.name)}
      onClose={options.close}
    />
  );
}

/** A table of one pick holds its rows' radios in one group, so the arrow keys move the pick. */
function PickGroup({
  table,
  selectionMode,
  isReadOnly,
  label,
  picks,
  shownIds,
  pageKey,
  onPick,
  children
}: {
  table: TableDisplay;
  selectionMode: 'one' | 'many' | undefined;
  isReadOnly: boolean;
  label: string;
  picks: TablePicks;
  shownIds: readonly string[] | undefined;
  pageKey: string;
  onPick: (rowIds: readonly string[]) => void;
  children: ReactNode;
}) {
  if ((selectionMode ?? table.selection?.mode) !== 'one') {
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
      isReadOnly={isReadOnly}
      value={shownPick}
      onChange={rowId => {
        if (isReadOnly) {
          return;
        }
        onPick([rowId]);
      }}
    >
      {children}
    </RadioGroup>
  );
}

/** The headers: each sorts its column, and a table of many picks has a box that picks every kept row. */
function TableHead({
  table,
  columns,
  options,
  selectionMode,
  columnLabels,
  ask,
  picks,
  keptIds,
  page,
  isBusy,
  freeze,
  onSort,
  onPick,
  onMatch,
  onPickAll
}: {
  table: TableDisplay;
  columns: readonly ShownColumn[];
  /** Each column's options, for a table large enough to offer them. */
  options: (ColumnOptions & {readonly filters: readonly TableFilter[]}) | undefined;
  selectionMode: 'one' | 'many' | undefined;
  columnLabels: ReadonlyMap<string, string>;
  ask: TableAsk;
  picks: TablePicks;
  keptIds: readonly string[] | undefined;
  page: TablePage;
  isBusy: boolean;
  freeze: TableFreeze;
  onSort: (column: string, reach: PressReach) => void;
  onPick: (rowIds: readonly string[]) => void;
  onMatch: (match: TableMatch) => void;
  onPickAll: () => void;
}) {
  // Shift with a press adds its column to the order.
  const reach = usePressReach();
  const mode = selectionMode ?? table.selection?.mode;
  const pickedCount = readKeptPickCount(picks, page, keptIds);
  const headerPick = computeHeaderPick(pickedCount, page.rowCount);
  const changeHeaderPick = (): void => {
    if (headerPick !== 'none') {
      const released = releaseKeptPicks(picks, ask, keptIds);
      if (released.kind === 'match') {
        onMatch(released.match);
        return;
      }
      onPick(released.rowIds);
      return;
    }
    if (selectionMode !== undefined) {
      onPickAll();
      return;
    }
    const query = computeTableQuery(ask, table.selection, readReaderLocale());
    onMatch({search: query.search, filters: query.filters, exceptRowIds: []});
  };
  return (
    <thead onPointerDownCapture={reach.note} onKeyDownCapture={reach.note}>
      <tr>
        <HeaderPickCell
          mode={mode}
          headerPick={headerPick}
          isBusy={isBusy}
          rowCount={page.rowCount}
          freeze={freeze}
          onChange={changeHeaderPick}
        />
        {columns.map(({column}, position) => (
          <SortHeader
            key={column.name}
            column={column}
            label={readColumnLabel(columnLabels, column.name)}
            sorting={ask.sorting}
            hasOptions={options !== undefined}
            frozen={readFrozenCell(freeze, position, mode)}
            onSort={() => onSort(column.name, reach.take())}
          >
            {options !== undefined && (
              <DisclosureButton
                id={options.computeTriggerId(column.name)}
                label={`Options for column ${readColumnLabel(columnLabels, column.name)}`}
                isExpanded={options.open?.name === column.name}
                controls={options.panelId}
                isSet={options.filters.some(filter => filter.column === column.name)}
                onPress={() => options.toggle(column.name)}
              />
            )}
          </SortHeader>
        ))}
      </tr>
    </thead>
  );
}

function HeaderPickCell({
  mode,
  headerPick,
  isBusy,
  rowCount,
  freeze,
  onChange
}: {
  mode: 'one' | 'many' | undefined;
  headerPick: 'none' | 'some' | 'all';
  isBusy: boolean;
  rowCount: number;
  freeze: TableFreeze;
  onChange: () => void;
}) {
  if (mode === undefined) {
    return null;
  }
  return (
    <th
      scope="col"
      className={selectCell}
      data-select=""
      data-frozen={freeze.frozen.length > 0 ? 'select' : undefined}
    >
      {mode === 'one' && <span className={srOnly}>Selected</span>}
      {mode === 'many' && (
        <Checkbox
          isLabelHidden
          isSelected={headerPick === 'all'}
          isIndeterminate={headerPick === 'some'}
          isDisabled={rowCount === 0}
          isReadOnly={isBusy}
          onChange={onChange}
        >
          {headerPick === 'none' ? 'Select all rows' : 'Deselect all rows'}
        </Checkbox>
      )}
    </th>
  );
}

function SortHeader({
  column,
  label,
  sorting,
  frozen,
  hasOptions,
  onSort,
  children
}: {
  column: TableDisplay['columns'][number];
  label: string;
  sorting: TableAsk['sorting'];
  frozen: FrozenCell;
  hasOptions: boolean;
  onSort: () => void;
  /** The column's options, beside its name. */
  children: ReactNode;
}) {
  const nameId = useId();
  const rank = sorting.findIndex(sort => sort.column === column.name);
  const direction = sorting[rank]?.isDescending === true ? 'descending' : 'ascending';
  const isRanked = rank !== -1 && sorting.length > 1;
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
      {...frozen}
      aria-sort={rank === 0 ? direction : undefined}
      aria-labelledby={computeHeaderNameIds(nameId, isRanked)}
    >
      <span className={headerCell} data-options={hasOptions ? '' : undefined}>
        <NativeButton
          variant="quiet"
          size="sm"
          labelOverflow="truncates"
          className={sortButton}
          onPress={onSort}
        >
          {/* The mark sits on the side away from the values' edge, so the name lines up with them. */}
          {column.align === 'end' && mark}
          <span id={`${nameId}-label`}>{label}</span>
          {isRanked && (
            <span id={`${nameId}-rank`} className={srOnly}>{`, sort ${rank + 1}, ${direction}`}</span>
          )}
          {column.align === 'start' && mark}
        </NativeButton>
        {children}
      </span>
    </th>
  );
}

/**
 * One page of rows, each picked by the identity the runtime gave it and named by its key. A row of a
 * table of one pick is picked by a click anywhere on it.
 */
function TableRows({
  table,
  columns,
  numberPrecision = 'computed',
  selectionMode,
  page,
  picks,
  keptIds,
  freeze,
  isBusy,
  onPick,
  onMatch
}: {
  table: TableDisplay;
  columns: readonly ShownColumn[];
  numberPrecision: NumberPrecision | undefined;
  selectionMode: 'one' | 'many' | undefined;
  page: TablePage;
  picks: TablePicks;
  keptIds: readonly string[] | undefined;
  freeze: TableFreeze;
  isBusy: boolean;
  onPick: (rowIds: readonly string[]) => void;
  onMatch: (match: TableMatch) => void;
}) {
  const mode = selectionMode ?? table.selection?.mode;
  const locale = readReaderLocale();
  // Shift with a click picks the rows from the last one clicked.
  const reach = usePressReach();
  const anchorRef = useRef<string | undefined>(undefined);
  const nameIndex = Math.max(
    0,
    table.columns.findIndex(column => column.name === table.selection?.key)
  );
  const pageIds = page.pageRowIds ?? [];
  const pickRow = (rowId: string): void => {
    if (mode === undefined || isBusy) {
      return;
    }
    const anchor = anchorRef.current;
    anchorRef.current = rowId;
    const pressReach = reach.take();
    if (picks.match !== undefined) {
      onMatch(computeMatchPick(picks.match, picks, page, pageIds, keptIds, anchor, rowId, pressReach));
      return;
    }
    if (pressReach === 'add' && mode === 'many') {
      onPick(selectRange(picks.rowIds, keptIds ?? pageIds, anchor, rowId));
      return;
    }
    onPick(toggleRow(picks.rowIds, rowId, mode));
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
              if (mode === 'one' && rowId !== undefined && !isPicked && !isOnRadio) {
                pickRow(rowId);
              }
            }}
          >
            {mode !== undefined && (
              <td
                className={selectCell}
                data-select=""
                data-frozen={freeze.frozen.length > 0 ? 'select' : undefined}
              >
                {rowId !== undefined && mode === 'many' && (
                  <Checkbox
                    isLabelHidden
                    isSelected={isPicked}
                    isReadOnly={isBusy}
                    onChange={() => pickRow(rowId)}
                  >
                    {name}
                  </Checkbox>
                )}
                {rowId !== undefined && mode === 'one' && (
                  <Radio value={rowId} isLabelHidden>
                    {name}
                  </Radio>
                )}
              </td>
            )}
            {columns.map(({column, index}, position) => (
              <td
                key={column.name}
                data-align={column.align}
                title={column.align === 'end' ? row[index] : undefined}
                {...readFrozenCell(freeze, position, mode)}
              >
                {column.align === 'end'
                  ? formatDisplayNumberText(row[index] ?? '', locale, numberPrecision)
                  : row[index]}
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
  externalPicks,
  shown,
  ask,
  picks,
  pickProblem,
  onAsk,
  onPick
}: {
  table: TableDisplay;
  externalPicks: boolean;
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
  const hasSelection = table.selection !== undefined || externalPicks;
  // The last page writes the widest numbers, so its words hold the width every page's take.
  const lastPage = {...shown.ask, pageIndex: pageCount - 1};
  return (
    <div className={footer}>
      <SteadyText widest={describeRows(rowCount, table.rowCount, lastPage)}>
        <span role="status">{shown.problem ?? describeRows(rowCount, table.rowCount, shown.ask)}</span>
      </SteadyText>
      {checkIsPaged(rowCount, shown.ask) && (
        <span className={pager}>
          <NativeIconButton
            size="sm"
            glyph={previousGlyph}
            label="Previous page"
            isDisabled={ask.pageIndex === 0}
            onPress={() => onAsk(current => ({...current, pageIndex: current.pageIndex - 1}))}
          />
          <SteadyText widest={describePage(pageCount - 1, pageCount)}>
            <span>{describePage(shown.ask.pageIndex, pageCount)}</span>
          </SteadyText>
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
      {hasSelection && (
        <SelectionStatus
          table={table}
          externalPicks={externalPicks}
          shown={shown}
          picks={picks}
          pickProblem={pickProblem}
          onPick={onPick}
        />
      )}
    </div>
  );
}

/** A footer text held at the width of its widest value, so the pager after it never moves as it pages. */
function SteadyText({widest, children}: {widest: string; children: ReactNode}) {
  return (
    <span className={steadyText}>
      {children}
      <span className={steadySizer} aria-hidden="true">
        {widest}
      </span>
    </span>
  );
}

/** Keeps selection status and Clear in the footer independently of paging. */
function SelectionStatus({
  table,
  externalPicks,
  shown,
  picks,
  pickProblem,
  onPick
}: {
  table: TableDisplay;
  externalPicks: boolean;
  shown: TableView;
  picks: TablePicks;
  pickProblem: string | undefined;
  onPick: (rowIds: readonly string[]) => void;
}) {
  const selection =
    picks.match === undefined
      ? describeSelection(picks.rowIds, shown.keptIds)
      : describeMatchedSelection(shown.page.pickedCount);
  const status = joinSentences([selection, describeDropped(picks.dropped), pickProblem]);
  const selectionStatus = externalPicks ? pickProblem : status;
  return (
    // Reserve room for the count and Clear so a first pick never rewraps the footer.
    <span className={pager}>
      <span className={steadyText}>
        <span role="status">{selectionStatus}</span>
        {!externalPicks && (
          <span className={steadySizer} aria-hidden="true">
            {describeWidestSelection(table.rowCount)}
          </span>
        )}
      </span>
      <span className={clearHolder} data-hidden={picks.match === undefined && picks.rowIds.length === 0}>
        <NativeButton size="sm" onPress={() => onPick([])}>
          Clear
        </NativeButton>
      </span>
    </span>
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
  hiddenCount,
  onRemove,
  onShowAll
}: {
  filters: readonly TableFilter[];
  columnLabels: ReadonlyMap<string, string>;
  hiddenCount: number;
  onRemove: (column: string) => void;
  onShowAll: () => void;
}) {
  if (filters.length === 0 && hiddenCount === 0) {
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
      {hiddenCount > 0 && (
        <li className={marker}>
          {describeHiddenColumns(hiddenCount)}
          <Button size="sm" variant="quiet" onPress={onShowAll}>
            Show all
          </Button>
        </li>
      )}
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
  '&:has([data-select]) td[data-align]': {narrowDown: {paddingInlineStart: SELECTABLE_START_PADDING}},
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

const selectCell = css({width: 'none', _pointerCoarse: {minWidth: 'touchTarget'}});

const srOnly = css({srOnly: true});

/** The cell supplies the edge, so the button adds no border inset before the values' padding. */
const sortButton = css({
  paddingInline: 'table.inline',
  gap: 'table.mark',
  borderWidth: 'none',
  'table:has([data-select]) &': {narrowDown: {paddingInlineStart: SELECTABLE_START_PADDING}},
  _moreContrast: {borderWidth: 'none'}
});

/**
 * A header's sort button and its column's options, a little apart. Beside the options, the button's end
 * padding goes, since they keep its name clear of the cell's edge, while its start padding lines the name
 * up with the values under it.
 */
const headerCell = css({
  display: 'flex',
  alignItems: 'center',
  gap: 'table.options',
  '[data-align="end"] > &': {justifyContent: 'flex-end'},
  '&[data-options]': {
    _pointerCoarse: {
      paddingInlineEnd: 'calc((token(sizes.touchTarget) - token(sizes.control.sm)) / 2)'
    }
  },
  '&[data-options] > button:first-child': {paddingInlineEnd: 'none'}
});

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

/*
 * Hooks.
 */

/**
 * A search or filter draft commits after typing rests, keeping paging and sorting current.
 * @sideEffect Schedules query updates.
 */
function useTableDraft(ask: TableAsk, setAsk: (update: (current: TableAsk) => TableAsk) => void) {
  const state = useState<TableDraft>({search: '', filters: []});
  const [draft] = state;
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
  }, [draft, ask, setAsk]);
  return state;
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
  onClamp: (ask: TableAsk) => void,
  projection: TableQuery['pointProjection']
): TableView {
  const [reply, setReply] = useState<Reply | undefined>(undefined);
  const [answered, setAnswered] = useState<ShownPage | undefined>(undefined);
  const {selection, tableId} = table;
  const isOwnPage = projection === undefined && picks.match === undefined && checkIsOwnPage(table, ask);
  const currency = JSON.stringify([projection]);
  const picksKey = JSON.stringify(picks);
  const query = computeTableQuery(ask, selection, readReaderLocale(), projection);
  const queryProblem = readTableQueryProblem(isOwnPage, cellName, query);
  const requestPage = useEffectEvent((request: {isCurrent: boolean}) => {
    void onQuery(cellName, query).then(answer => {
      if (request.isCurrent) {
        settleAnswer(normalizePointPage(answer), ask, picks, tableId, currency, {
          onReply: setReply,
          onPage: setAnswered,
          onClamp
        });
      }
    });
  });
  useEffect(() => {
    if (isOwnPage || queryProblem !== undefined) {
      return undefined;
    }
    const request = {isCurrent: true};
    requestPage(request);
    return () => {
      request.isCurrent = false;
    };
  }, [isOwnPage, queryProblem, ask, currency, picksKey, selection, tableId, onQuery, onClamp, cellName]);
  const currentReply = readCurrencyReply(reply, currency, projection);
  const currentAnswer = readCurrencyAnswer(answered, currency, projection, tableId);
  return computeTableView(table, ask, picks, {
    isOwnPage,
    queryProblem,
    reply: currentReply,
    answered,
    currentAnswer,
    isProjectionCurrent: projection === undefined || (answered !== undefined && currentAnswer === answered)
  });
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
 * Which column's options are open, one at a time, and which columns the reader hid. Closing the options
 * returns focus to their column's button, and Hide gives it to a neighbour's, never to a button gone.
 */
function useColumnOptions(table: TableDisplay, label: string): ColumnOptions {
  const panelId = useId();
  const [openName, setOpenName] = useState<string | undefined>(undefined);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(NO_HIDDEN);
  const shown = table.columns
    .map((column, index) => ({column, index}))
    .filter(({column}) => !hidden.has(column.name));
  const computeTriggerId = (columnName: string): string =>
    `${panelId}-${table.columns.findIndex(column => column.name === columnName)}`;
  return {
    panelId,
    shown,
    hiddenCount: table.columns.length - shown.length,
    open: shown.find(({column}) => column.name === openName)?.column,
    toggle: columnName => setOpenName(current => (current === columnName ? undefined : columnName)),
    close: () => {
      if (openName !== undefined) {
        requestAnimationFrame(() => document.getElementById(computeTriggerId(openName))?.focus());
      }
      setOpenName(undefined);
    },
    hide: columnName => {
      if (shown.length <= 1) {
        return;
      }
      // The next column's options take focus, or the one before when the hidden column was last.
      const at = shown.findIndex(({column}) => column.name === columnName);
      const neighbour = shown[at + 1] ?? shown[at - 1];
      setHidden(current => new Set([...current, columnName]));
      if (neighbour !== undefined) {
        requestAnimationFrame(() =>
          document.getElementById(computeTriggerId(neighbour.column.name))?.focus()
        );
      }
    },
    showAll: () => setHidden(NO_HIDDEN),
    computeTriggerId,
    label
  };
}

/*
 * Helpers.
 */

function readFrozenCell(
  freeze: TableFreeze,
  position: number,
  selection: 'one' | 'many' | undefined
): FrozenCell {
  if (position >= freeze.frozen.length) {
    return {};
  }
  const startIndex = position + (selection === undefined ? 0 : 1);
  return {
    'data-frozen': position === freeze.frozen.length - 1 ? 'edge' : 'inner',
    style: {[FROZEN_START_VAR]: `${freeze.starts[startIndex] ?? 0}px`} as CSSProperties
  };
}

function describePickOutcome(outcome: PickOutcome): string | undefined {
  if (outcome === 'refused') {
    return PICKS_REFUSED;
  }
  return undefined;
}

function checkIsToolbarShown(
  chrome: {readonly isSearchShown: boolean; readonly isColumnMenuShown: boolean},
  besideSearch: ReactNode
): boolean {
  return (
    chrome.isSearchShown || chrome.isColumnMenuShown || (besideSearch !== undefined && besideSearch !== false)
  );
}

function computeMatchPick(
  match: TableMatch,
  picks: TablePicks,
  page: TablePage,
  pageIds: readonly string[],
  keptIds: readonly string[] | undefined,
  anchor: string | undefined,
  rowId: string,
  reach: PressReach
): TableMatch {
  const rowIndex = pageIds.indexOf(rowId);
  const action = readIsRowPicked(picks, page, rowIndex, rowId) ? 'unpick' : 'pick';
  if (reach === 'add') {
    const range = selectRange([], keptIds ?? pageIds, anchor, rowId);
    return range.reduce((current, id) => toggleMatchRow(current, id, action), match);
  }
  return toggleMatchRow(match, rowId, action);
}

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

function readTableQueryProblem(isOwnPage: boolean, cellName: string, query: TableQuery): string | undefined {
  if (isOwnPage) {
    return undefined;
  }
  return readQueryProblem(cellName, query);
}

function pointId(point: {readonly series: number; readonly index: number}): string {
  return `${point.series}:${point.index}`;
}

function normalizePointPage(page: TablePage | undefined): TablePage | undefined {
  if (page?.pagePoints === undefined) {
    return page;
  }
  return {
    ...page,
    pageRowIds: page.pagePoints.map(pointId),
    rowIds: page.rowPoints?.map(pointId)
  };
}

function readCurrencyReply(
  reply: Reply | undefined,
  currency: string,
  projection: TableQuery['pointProjection']
): Reply | undefined {
  if (projection !== undefined && reply?.currency !== currency) {
    return undefined;
  }
  return reply;
}

function readCurrencyAnswer(
  answer: ShownPage | undefined,
  currency: string,
  projection: TableQuery['pointProjection'],
  tableId: number
): ShownPage | undefined {
  if (projection !== undefined && answer === undefined) {
    return undefined;
  }
  if (
    projection !== undefined &&
    answer !== undefined &&
    (answer.currency !== currency || answer.page.tableId !== tableId)
  ) {
    return undefined;
  }
  return answer;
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
  currency: string,
  outcome: {
    readonly onReply: (reply: Reply) => void;
    readonly onPage: (shown: ShownPage) => void;
    readonly onClamp: (ask: TableAsk) => void;
  }
): void {
  if (answer === undefined || answer.tableId !== tableId) {
    outcome.onReply({ask, picks, tableId, currency, isAnswered: answer !== undefined});
    return;
  }
  const clamped = clampPage(ask, answer.rowCount);
  if (clamped !== ask) {
    outcome.onClamp(clamped);
    return;
  }
  outcome.onReply({ask, picks, tableId, currency, isAnswered: true});
  outcome.onPage({page: answer, ask, picks, currency});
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
    readonly currentAnswer: ShownPage | undefined;
    readonly isProjectionCurrent: boolean;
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
  const isBusy = checkIsWaiting(ask, picks, replied, state.currentAnswer, state);
  return {
    ...shown,
    keptIds: shown.page.rowIds ?? (isOwnPage ? table.pageRowIds : undefined),
    isBusy,
    isPickUnavailable: isBusy || !state.isProjectionCurrent,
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
  return answer !== undefined && answer.ask === ask && JSON.stringify(answer.picks) === JSON.stringify(picks);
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

/** A header is named by its sort button's words alone, its rank among several, never by its options. */
function computeHeaderNameIds(nameId: string, isRanked: boolean): string {
  return isRanked ? `${nameId}-label ${nameId}-rank` : `${nameId}-label`;
}
