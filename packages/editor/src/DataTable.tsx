import {formatDisplayNumberText} from '@typerionlabs/format/numbers';
import type {NumberPrecision} from '@typerionlabs/format/numbers';
import type {DisplayValue, TableMatch, TablePage, TableQuery} from '@typerionlabs/runtime';
import {
  Button,
  closeGlyph,
  createLazyPart,
  DisclosureButton,
  Icon,
  IconButton,
  NativeButton,
  NativeIconButton,
  nextGlyph,
  NativeSelect,
  previousGlyph,
  SearchField,
  sortAscendingGlyph,
  sortDescendingGlyph,
  useNeededPart
} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useId, useRef, useState} from 'react';
import type {ComponentProps, CSSProperties, ReactNode} from 'react';

import {MultipleRowSelection, readIsRowPicked, SingleRowSelection, usePressReach} from '#/RowSelection.tsx';
import type {PressReach, RowSelectionParts} from '#/RowSelection.tsx';
import type {TablePicks} from '#/runStates.ts';
import {
  checkIsFirstPage,
  checkIsPaged,
  checkIsSettled,
  clampPage,
  computeNextSorting,
  computeTableChrome,
  computeTableQuery,
  describeFilter,
  describeHiddenColumns,
  describePage,
  describeRows,
  FIRST_ASK,
  listActiveFilters,
  PAGE_SIZES,
  readQueryProblem,
  readReaderLocale,
  replaceFilter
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

/**
 * A column's options, which load as a pointer or focus reaches a column's button. A panel whose code
 * fails stays closed, and the next press asks again.
 */
const COLUMN_PANEL = createLazyPart(() => import('#/ColumnPanel.tsx').then(module => module.ColumnPanel));

/** How long typing rests before a search or a filter is asked for, so each key doesn't send a query. */
const TYPING_REST_MS = 200;

const NO_HIDDEN: ReadonlySet<string> = new Set();

/** Where a frozen column of values stays. */
const FROZEN_START_VAR = '--frozen-start';

const TABLE_COLUMN_COUNT_VAR = '--table-value-columns';

/** A phone's value columns give the selection column its width back without moving their header labels. */
const SELECTABLE_START_PADDING = `max(0px, calc(token(spacing.table.inline) - token(sizes.touchTarget) / var(${TABLE_COLUMN_COUNT_VAR})))`;

const UNANSWERED = 'The table didn’t answer. Run its cell again.';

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
  queryPhase?: 'running' | 'ready';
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
  queryPhase = 'ready',
  onQuery,
  onPick,
  onMatch
}: ComponentProps<typeof DataTable>) {
  const label = `Table of cell ${cellName}`;
  const columnLabels = computeColumnLabels(table.columns);
  const [ask, setAsk] = useState(FIRST_ASK);
  const [draft, setDraft] = useTableDraft(ask, setAsk);
  const chrome = computeTableChrome(table.rowCount, table.columns.length);
  const shown = useTablePage(cellName, table, ask, picks, onQuery, setAsk, {
    projection: pickSource?.pointProjection,
    phase: queryPhase
  });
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
  const sort = (column: string, reach: PressReach): void => {
    const mode = SORT_REACH[reach];
    setAsk(current => ({
      ...current,
      sorting: computeNextSorting(current.sorting, column, mode),
      pageIndex: 0
    }));
  };
  const isToolbarShown = checkIsToolbarShown(chrome, besideSearch);
  const options = useColumnOptions(table, label);
  const freeze = useTableFreeze(scrollRef, options.shown, pageKey);

  const renderTable = (selection?: RowSelectionParts): ReactNode => {
    const tableContent = (
      <table
        className={tableStyle}
        style={{[TABLE_COLUMN_COUNT_VAR]: Math.max(1, freeze.columns.length)} as CSSProperties}
      >
        <TableHead
          columns={freeze.columns}
          options={chrome.isColumnMenuShown ? {...options, filters: draft.filters} : undefined}
          selection={selection}
          columnLabels={columnLabels}
          ask={ask}
          freeze={freeze}
          onSort={sort}
        />
        <TableRows
          table={table}
          columns={freeze.columns}
          numberPrecision={numberPrecision}
          selection={selection}
          page={shown.page}
          picks={picks}
          freeze={freeze}
        />
      </table>
    );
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
          {selection?.wrapTable === undefined ? tableContent : selection.wrapTable(tableContent)}
        </div>
        <TableFooter table={table} shown={shown} ask={ask} onAsk={setAsk} selection={selection?.footer} />
      </div>
    );
  };
  return renderTableSelection({
    table,
    picks,
    pickSource,
    onPick,
    onMatch,
    label,
    shown,
    ask,
    freeze,
    pageKey,
    renderTable
  });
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
  const {loaded: ColumnPanel} = useNeededPart(COLUMN_PANEL, column !== undefined, {onFailed: options.close});
  if (column === undefined || ColumnPanel === undefined) {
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

/** Sorting and selection headers share one row without sharing their interaction contracts. */
function TableHead({
  columns,
  options,
  selection,
  columnLabels,
  ask,
  freeze,
  onSort
}: {
  columns: readonly ShownColumn[];
  options: (ColumnOptions & {readonly filters: readonly TableFilter[]}) | undefined;
  selection: RowSelectionParts | undefined;
  columnLabels: ReadonlyMap<string, string>;
  ask: TableAsk;
  freeze: TableFreeze;
  onSort: (column: string, reach: PressReach) => void;
}) {
  const reach = usePressReach();
  return (
    <thead onPointerDownCapture={reach.note} onKeyDownCapture={reach.note}>
      <tr>
        {selection?.header}
        {columns.map(({column}, position) => (
          <SortHeader
            key={column.name}
            column={column}
            label={readColumnLabel(columnLabels, column.name)}
            sorting={ask.sorting}
            hasOptions={options !== undefined}
            frozen={readFrozenCell(freeze, position, selection)}
            onSort={() => onSort(column.name, reach.take())}
          >
            {options !== undefined && (
              <DisclosureButton
                id={options.computeTriggerId(column.name)}
                label={`Options for column ${readColumnLabel(columnLabels, column.name)}`}
                isExpanded={options.open?.name === column.name}
                controls={options.panelId}
                isSet={options.filters.some(filter => filter.column === column.name)}
                onHoverStart={prepareColumnPanel}
                onFocus={prepareColumnPanel}
                onPressStart={prepareColumnPanel}
                onPress={() => options.toggle(column.name)}
              />
            )}
          </SortHeader>
        ))}
      </tr>
    </thead>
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

/** Selection owners supply rows without duplicating value formatting or frozen offsets. */
function TableRows({
  table,
  columns,
  numberPrecision = 'computed',
  selection,
  page,
  picks,
  freeze
}: {
  table: TableDisplay;
  columns: readonly ShownColumn[];
  numberPrecision: NumberPrecision | undefined;
  selection: RowSelectionParts | undefined;
  page: TablePage;
  picks: TablePicks;
  freeze: TableFreeze;
}) {
  const locale = readReaderLocale();
  const nameIndex = Math.max(
    0,
    table.columns.findIndex(column => column.name === table.selection?.key)
  );
  const pageIds = page.pageRowIds ?? [];
  return (
    <tbody
      onPointerDownCapture={selection?.notePress}
      onKeyDownCapture={selection?.notePress}
      // Shift with a click would select the page's text from the last click to this one.
      onMouseDown={event => {
        if (event.shiftKey) {
          event.preventDefault();
        }
      }}
    >
      {page.rows.map((row, rowIndex) => {
        const rowId = pageIds[rowIndex];
        const name = `Select ${row[nameIndex] ?? ''}`;
        const cells = columns.map(({column, index}, position) => (
          <td
            key={column.name}
            data-align={column.align}
            title={column.align === 'end' ? row[index] : undefined}
            {...readFrozenCell(freeze, position, selection)}
          >
            {column.align === 'end'
              ? formatDisplayNumberText(row[index] ?? '', locale, numberPrecision)
              : row[index]}
          </td>
        ));
        if (selection !== undefined) {
          return selection.renderRow({rowId, rowIndex, name, children: cells});
        }
        return (
          <tr key={rowIndex} data-picked={readIsRowPicked(picks, page, rowIndex, rowId)}>
            {cells}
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
  onAsk,
  selection
}: {
  table: TableDisplay;
  shown: TableView;
  ask: TableAsk;
  onAsk: (change: (current: TableAsk) => TableAsk) => void;
  selection: ReactNode;
}) {
  const chrome = computeTableChrome(table.rowCount, table.columns.length);
  const {rowCount} = shown.page;
  const pageCount = Math.max(1, Math.ceil(rowCount / shown.ask.pageSize));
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
      {selection}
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
  contain: 'inline-size',
  minWidth: 'none',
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
  {projection, phase}: {projection: TableQuery['pointProjection']; phase: 'running' | 'ready'}
): TableView {
  const [reply, setReply] = useState<Reply | undefined>(undefined);
  const [answered, setAnswered] = useState<ShownPage | undefined>(undefined);
  const {selection, tableId} = table;
  const isOwnPage = projection === undefined && picks.match === undefined && checkIsOwnPage(table, ask);
  const currency = JSON.stringify([projection]);
  const picksKey = JSON.stringify(picks);
  const query = computeTableQuery(ask, selection, readReaderLocale(), projection);
  const queryProblem = readTableQueryProblem(isOwnPage, cellName, query);
  const checkCanSettle = useEffectEvent(() => phase === 'ready');
  const requestPage = useEffectEvent((request: {isCurrent: boolean}) => {
    void onQuery(cellName, query).then(answer => {
      if (request.isCurrent && checkCanSettle()) {
        settleAnswer(normalizePointPage(answer), ask, picks, tableId, currency, {
          onReply: setReply,
          onPage: setAnswered,
          onClamp
        });
      }
    });
  });
  useEffect(() => {
    if (phase === 'running' || isOwnPage || queryProblem !== undefined) {
      return undefined;
    }
    const request = {isCurrent: true};
    requestPage(request);
    return () => {
      request.isCurrent = false;
    };
  }, [
    phase,
    isOwnPage,
    queryProblem,
    ask,
    currency,
    picksKey,
    selection,
    tableId,
    onQuery,
    onClamp,
    cellName
  ]);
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

/** @sideEffect Loads a column's options. A failure waits for the press, which tries again and says so. */
function prepareColumnPanel(): void {
  COLUMN_PANEL.load().catch(() => undefined);
}

function renderTableSelection({
  table,
  picks,
  pickSource,
  onPick,
  onMatch,
  label,
  shown,
  ask,
  freeze,
  pageKey,
  renderTable
}: Pick<ComponentProps<typeof DataTable>, 'table' | 'picks' | 'pickSource' | 'onPick' | 'onMatch'> & {
  label: string;
  shown: TableView;
  ask: TableAsk;
  freeze: TableFreeze;
  pageKey: string;
  renderTable: (selection?: RowSelectionParts) => ReactNode;
}): ReactNode {
  const mode = pickSource?.mode ?? table.selection?.mode;
  if (mode === 'one') {
    return (
      <SingleRowSelection
        label={label}
        rowId={picks.rowIds[0]}
        shownIds={shown.page.pageRowIds}
        pageKey={pageKey}
        keptIds={shown.keptIds}
        dropped={picks.dropped}
        totalRowCount={table.rowCount}
        isExternal={pickSource !== undefined}
        isReadOnly={shown.isPickUnavailable}
        hasFrozenColumns={freeze.frozen.length > 0}
        onPick={rowId => onPick(rowId === undefined ? [] : [rowId])}
      >
        {renderTable}
      </SingleRowSelection>
    );
  }
  if (mode === 'many') {
    return (
      <MultipleRowSelection
        picks={picks}
        page={shown.page}
        keptIds={shown.keptIds}
        ask={ask}
        readMatchQuery={
          pickSource === undefined
            ? () => {
                const query = computeTableQuery(ask, table.selection, readReaderLocale());
                return {search: query.search, filters: query.filters};
              }
            : undefined
        }
        readBatchRowIds={() => shown.page.rowPoints?.map(pointId)}
        totalRowCount={table.rowCount}
        isExternal={pickSource !== undefined}
        isReadOnly={shown.isPickUnavailable}
        hasFrozenColumns={freeze.frozen.length > 0}
        onPick={onPick}
        onMatch={onMatch}
      >
        {renderTable}
      </MultipleRowSelection>
    );
  }
  return renderTable();
}

function readFrozenCell(
  freeze: TableFreeze,
  position: number,
  selection: RowSelectionParts | undefined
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

function checkIsToolbarShown(
  chrome: {readonly isSearchShown: boolean; readonly isColumnMenuShown: boolean},
  besideSearch: ReactNode
): boolean {
  return (
    chrome.isSearchShown || chrome.isColumnMenuShown || (besideSearch !== undefined && besideSearch !== false)
  );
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
