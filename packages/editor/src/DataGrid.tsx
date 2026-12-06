import type {DataColumnType as DataType} from '@typerionlabs/format';
import {
  computeKeyLookupName,
  readCheckbox,
  readDataTable,
  readTableFile,
  summarizeSelection,
  writeCsv,
  writeTsv,
  readCsvHeader,
  parsePastedText
} from '@typerionlabs/format/data';
import type {DataColumn, DataSettings, DataIssue} from '@typerionlabs/format/data';
import {formatDisplayNumberText} from '@typerionlabs/format/numbers';
import {
  Icon,
  chevronDownGlyph,
  Button,
  Checkbox,
  HiddenFileInput,
  InlineCode,
  SearchField,
  TextArea,
  Menu,
  MenuItem,
  CheckboxMenuSection,
  RadioMenuSection,
  MenuSeparator,
  Tooltip,
  useMediaQuery
} from '@typerionlabs/ui';
import {useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useId} from 'react';
import type {
  ClipboardEvent,
  KeyboardEvent,
  PointerEvent,
  CSSProperties,
  RefObject,
  UIEvent,
  DragEvent,
  FocusEvent
} from 'react';

import {
  dataGrid,
  gridBody,
  gridAddColumn,
  gridAddRow,
  gridAddRowLabel,
  gridButton,
  gridCell,
  gridColumnHeader,
  gridColumnMenuButton,
  gridColumnName,
  gridColumnType,
  gridFlagMessage,
  gridFrame,
  gridHeader,
  gridInput,
  gridMatchCount,
  gridNote,
  gridRow,
  gridRowHeader,
  gridRowNumber,
  gridSearch,
  gridStatus,
  gridTable,
  gridToolbar,
  gridViewport,
  gridVirtualRow,
  rowHeaderWidth
} from '#/DataGrid.styles.ts';
import {
  applySourceEdits,
  checkIsInRange,
  clearRange,
  computeRange,
  copyRange,
  deleteColumn,
  deleteRows,
  dropColumnSettings,
  appendRecords,
  checkIsBlankRow,
  computeAdvance,
  findFieldAt,
  findMatches,
  followHeaderSettings,
  HEADER_ROW,
  insertColumn,
  insertRow,
  insertRows,
  listSelectedCells,
  moveFocus,
  normalizeCheckboxBlock,
  pasteBlock,
  readCell,
  readMove,
  readRecords,
  keepColumnSettings,
  recordHistory,
  redoHistory,
  renameColumnSettings,
  setCell,
  setColumnKey,
  setColumnSet,
  setColumnType,
  undoHistory,
  computeBlockWidth
} from '#/dataGrid.ts';
import type {GridHistory, GridMove, GridPosition, GridRecords, GridSelection} from '#/dataGrid.ts';
import {DiagnosticText} from '#/DiagnosticText.tsx';
import {computeVimMove, computeVimRow, IDLE_PENDING, readGridVimKey} from '#/gridVim.ts';
import type {GridVimCommand, GridVimMode, GridVimMove} from '#/gridVim.ts';
import {useKeyBindings} from '#/keyBindings.ts';
import {useDraftText} from '#/lib/draftText.ts';
import type {DraftCommit, DraftKey} from '#/lib/draftText.ts';
import {SizeRefusalContext} from '#/lib/sizeRefusal.ts';
import {scrollClearOfOverlays} from '#/overlayClearance.ts';
import type {DataGridActions} from '#/types/dataGrid.ts';
import type {CellSourceView} from '#/types/source.ts';
import {moveToNeighborCell, readEntryColumn, VIM_ENTER_EVENT} from '#/vimCells.ts';
import type {VimEntry} from '#/vimCells.ts';
import {
  checkOwnsVimRegisterTurn,
  completeVimRegisterTurn,
  discardVimRegisterTurns,
  enqueueVimRegisterTurn,
  loadVim,
  readVim,
  type VimModules,
  type VimTurnOwner
} from '#/vimLoad.ts';
import {hideModeBar, showModeBar, showVimMessage} from '#/vimModeBar.ts';
import {css} from '#styled-system/css/index.js';
import {token} from '#styled-system/tokens/index.js';

/*
 * Types.
 */

type SentencePart = {readonly kind: 'text' | 'code'; readonly text: string};
type GridDocument = Readonly<ReturnType<typeof useGridDocument>>;
type GridNavigation = Readonly<ReturnType<typeof useGridSelection>>;
type GridEditing = Readonly<ReturnType<typeof useGridEditing>>;
type GridVimResource = Readonly<ReturnType<typeof useGridVimResource>>;
type VimInput =
  | Extract<VimRequest, {kind: 'yank'}>
  | {readonly kind: 'change'; readonly command: Exclude<RegisterCommand, {kind: 'yank-rows'}>};
type VimExecute = (
  command: Exclude<RegisterCommand, {kind: 'yank-rows'}>,
  register: VimRegisterModule
) => 'updated' | 'unchanged';

type GridSurfaceData = {
  readonly records: GridRecords;
  readonly header: readonly string[];
  readonly rowCount: number;
  readonly columnCount: number;
  readonly issues: ReadonlyMap<string, DataIssue>;
  readonly columns: GridColumns;
};
type GridSurfaceInput = Pick<
  ReturnType<typeof useGridInput>,
  'fieldEvents' | 'onKeyDown' | 'onCopy' | 'onCut' | 'onPaste' | 'onAddRow' | 'onAddRowKeyDown'
>;

type GridColumns = {
  readonly byIndex: ReadonlyMap<number, DataColumn>;
  readonly keyIndex: number | undefined;
  readonly checkboxes: ReadonlySet<number>;
};
type GridSelectionView = {
  readonly focus: GridPosition;
  readonly range: ReturnType<typeof computeRange>;
};
type GridFieldEvents = {
  readonly onPointerDown: (event: PointerEvent<HTMLElement>, position: GridPosition) => void;
  readonly onPointerEnter: (position: GridPosition) => void;
  readonly onClick: (position: GridPosition) => void;
  readonly onEdit: (position: GridPosition, value: string, caret?: Caret) => void;
  readonly onToggle: (position: GridPosition) => void;
  readonly onEditKey: (event: KeyboardEvent<HTMLTextAreaElement>) => DraftKey<EditAction> | undefined;
  readonly onEditCommit: (edit: Editing, draft: string, via: EditAction | 'blur') => DraftCommit;
  readonly onEditCancel: (edit: Editing) => void;
  readonly onMenu: (element: Element, position: GridPosition) => void;
};
type GridMenuActions = {
  readonly close: () => void;
  readonly changeColumns: (columns: DataSettings) => void;
  readonly insertColumn: (side: 'before' | 'after') => void;
  readonly deleteColumn: () => void;
  readonly insertRow: (side: 'before' | 'after') => void;
  readonly deleteRows: (rows: {readonly top: number; readonly bottom: number}) => void;
};

/** A value being typed, where, what it started as, and where its caret starts. */
type Editing = {readonly position: GridPosition; readonly value: string; readonly caret: Caret};
type EditAction = 'run' | 'escape' | 'next' | 'down' | 'previous' | 'up';

type VimRegisterModule = VimModules['register'];

type VimContext = {
  readonly cellName: string;
  readonly source: string;
  readonly columns: DataSettings;
  readonly selection: GridSelection;
};
type RegisterCommand = Extract<GridVimCommand, {kind: 'delete-rows' | 'yank-rows' | 'paste'}>;
type VimRequest =
  | {readonly kind: 'yank'; readonly text: string; readonly lineCount: number}
  | {
      readonly kind: 'change';
      readonly owner: object;
      readonly command: Exclude<RegisterCommand, {kind: 'yank-rows'}>;
    };
type VimWork = VimTurnOwner & {
  context: VimContext | undefined;
  owner: object;
  readonly queue: VimRequest[];
  phase: 'idle' | 'running' | 'commit';
  isRequested: boolean;
  isFailed: boolean;
  isRetired: boolean;
  onReady: ((module: VimRegisterModule) => void) | undefined;
  onFailure: (() => void) | undefined;
};

/** Where an edit's caret starts: past its text, as typing over a value needs, or before it, for Vim's `i`. */
type Caret = 'start' | 'end';

/** A menu's real anchor stays stable while the virtualized row remains mounted. */
type GridMenuState = (
  | {readonly kind: 'column'; readonly column: number}
  | {readonly kind: 'row'; readonly row: number}
) & {readonly triggerRef: RefObject<Element | null>};

/** A file chosen or dropped, waiting for the author to say whether it replaces the table or adds to it. */
type Incoming =
  | {readonly kind: 'table'; readonly fileName: string; readonly records: GridRecords}
  | {readonly kind: 'problem'; readonly text: string};

/**
 * What a move asks of the page once it renders: the focus, or only the cell scrolled into view. A Vim
 * key's move also brings the cell into the window, clear of the floating header and the mode bar, since
 * `j` and `k` arrive from cells that may be far away.
 */
type FocusRequest = 'focus' | 'focus-in-view' | 'scroll';

/**
 * Whether the grid shows a blank row after the table's own, for the author to type into. It joins the
 * table once it holds a value, and goes when the focus leaves it blank, so a stray click adds nothing.
 */
type PendingRow = 'shown' | 'none';

/** Where the focus is: on the grid's own cells, a row or column menu included, or anywhere else. */
type FocusPlace = 'rows' | 'away';

/*
 * Constants.
 */

/** Rows rendered past each edge of the view, so a fast scroll shows rows rather than a gap. */
const OVERSCAN_ROWS = 8;

/** The most rows the grid shows before it scrolls, the header aside. */
const VISIBLE_ROWS = 12;

/** The header and add-row control each occupy a row inside the scrolling frame. */
const FRAME_CHROME_ROWS = 2;

/** A column's width in characters, from its longest value, within these bounds. */
const MIN_COLUMN_CH = 6;
const MAX_COLUMN_CH = 28;

/** A column header's room past its name and type: its padding, the gaps, and its menu button. */
const HEADER_CHROME_CH = 7;

/** The same on a phone, whose header packs them closer, so a small table fits its width. */
const HEADER_CHROME_NARROW_CH = 6;

/** A type's name in a column's header and its menu. */
const TYPE_LABELS: Readonly<Record<DataType, string>> = {
  number: 'Number',
  text: 'Text',
  boolean: 'Checkbox',
  date: 'Date'
};

/** A type's name inside a sentence, as in "Each kelvin is a number", in the values' own words. */
const TYPE_WORDS: Readonly<Record<DataType, string>> = {
  number: 'a number',
  text: 'text',
  boolean: 'checked or not',
  date: 'a date'
};

/** Below this many rows, a table fits in view and needs no search. */
const SEARCH_MIN_ROWS = 20;

const TYPE_CHOICES: readonly DataType[] = ['number', 'text', 'boolean', 'date'];

// Whole-table validation touches every value; large grids surface the data-file option.
const LARGE_TABLE_VALUES = 25_000;

const EMPTY_SELECTION: GridSelection = {anchor: {row: 0, column: 0}, focus: {row: 0, column: 0}};

const EMPTY_HISTORY: GridHistory = {past: [], future: []};

/*
 * Components.
 */

/**
 * A data cell's table as a spreadsheet grid, on the ARIA grid pattern. It renders only the rows in
 * view, so a table of thousands of rows stays quick, and every key, selection and paste works on the
 * table's own row and column indices. Its edits have their own undo, apart from the page's.
 */
export function DataGrid({
  cellName,
  source,
  columns,
  onChange,
  onViewChange,
  onRun,
  onActionsChange
}: {
  readonly cellName: string;
  readonly source: string;
  readonly columns: DataSettings;
  readonly onChange: (source: string, columns: DataSettings) => void;
  readonly onViewChange: (view: CellSourceView | undefined) => void;
  readonly onRun: () => void;
  readonly onActionsChange: (actions: DataGridActions | undefined) => void;
}) {
  const {frameRef, viewportRef, gridRef, addRowRef} = useGridElements();
  const keyBindings = useKeyBindings();
  const vimResource = useGridVimResource();
  const doc = useGridDocument(
    cellName,
    source,
    columns,
    onChange,
    vimResource.noteChange,
    vimResource.reportProblem
  );
  const navigation = useGridSelection(doc.records, doc.rowCount, doc.columnCount, vimResource.noteChange);
  const menus = useGridMenus(gridRef, doc, navigation);
  function showPending(): void {
    doc.showPending();
    menus.focusRows();
  }

  const editor = useGridEditing(
    doc,
    navigation,
    menus.close,
    showPending,
    onRun,
    keyBindings,
    vimResource.noteChange,
    menus.focusPlace
  );
  const viewport = useGridViewport(
    gridRef,
    viewportRef,
    frameRef,
    doc,
    navigation,
    editor.editing,
    onViewChange
  );
  const files = useGridFiles(doc, onActionsChange);
  const input = useGridInput(
    doc,
    navigation,
    editor,
    gridRef,
    addRowRef,
    keyBindings,
    vimResource,
    onRun,
    menus.open,
    showPending,
    menus.focusPlace
  );
  const cellFocus = useCellFocus(gridRef, menus.onFocus);
  const {focus, range} = navigation.view;
  const focusedIssue = doc.issues.get(`${focus.row}:${focus.column}`);
  function fixColumnType(name: string, type: DataType): void {
    doc.apply(doc.records, setColumnType(columns, name, type));
  }

  return (
    <div
      className={dataGrid}
      ref={frameRef}
      data-dropping={files.isDropping}
      onFocus={cellFocus.onFocus}
      onBlur={menus.onBlur}
      onDragOver={files.onDragOver}
      onDragLeave={files.onDragLeave}
      onDrop={files.onDrop}
    >
      {vimResource.problem !== undefined && (
        <p className={gridNote} role="alert">
          {vimResource.problem}
          <Button className={gridButton} onPress={vimResource.dismissProblem}>
            Dismiss
          </Button>
        </p>
      )}
      <HiddenFileInput
        inputRef={files.inputRef}
        accept={['.csv', '.tsv', 'text/csv', 'text/tab-separated-values']}
        count="one"
        onSelect={files.onSelect}
      />
      <GridToolbar
        cellName={cellName}
        rowCount={doc.rowCount}
        search={navigation.search}
        flagged={doc.flags}
        focus={focus}
        onSelect={navigation.select}
      />
      <GridImport incoming={files.incoming} onImport={files.importTable} onDismiss={files.dismiss} />
      <GridSurface
        cellName={cellName}
        table={doc.surface}
        selection={navigation.view}
        editing={editor.editing}
        matches={navigation.search.matchKeys}
        input={input}
        viewport={viewport}
        tracks={viewport.tracks}
        gridRef={gridRef}
        viewportRef={viewportRef}
        addRowRef={addRowRef}
        onAddColumn={menus.appendColumn}
      />
      <GridStatus
        cellName={cellName}
        records={doc.records}
        selection={navigation.selection}
        columns={doc.columnView}
        issue={focusedIssue}
        columnHelp={cellFocus.columnHelp}
        onFixType={fixColumnType}
      />
      <GridContextMenu
        menu={menus.menu}
        id={menus.id}
        header={doc.header}
        columnSettings={columns}
        columns={doc.columnView}
        range={range}
        actions={menus.actions}
      />
    </div>
  );
}

function GridSurface({
  cellName,
  table,
  selection,
  editing,
  matches,
  input,
  viewport,
  tracks,
  gridRef,
  viewportRef,
  addRowRef,
  onAddColumn
}: {
  readonly cellName: string;
  readonly table: GridSurfaceData;
  readonly selection: GridSelectionView;
  readonly editing: Editing | undefined;
  readonly matches: ReadonlySet<string>;
  readonly input: GridSurfaceInput;
  readonly viewport: Readonly<ReturnType<typeof useGridViewport>>;
  readonly tracks: string;
  readonly gridRef: RefObject<HTMLDivElement | null>;
  readonly viewportRef: RefObject<HTMLDivElement | null>;
  readonly addRowRef: RefObject<HTMLButtonElement | null>;
  readonly onAddColumn: () => void;
}) {
  return (
    <div
      className={gridFrame}
      onKeyDown={input.onKeyDown}
      style={
        {
          '--data-column-tracks': tracks,
          '--data-viewport-rows': VISIBLE_ROWS + FRAME_CHROME_ROWS,
          '--data-body-height': `calc(var(--data-row-height) * ${table.rowCount})`
        } as CSSProperties
      }
    >
      <div
        className={gridViewport}
        ref={viewportRef}
        onScroll={viewport.onScroll}
        onCopy={input.onCopy}
        onCut={input.onCut}
        onPaste={input.onPaste}
      >
        <div
          className={gridTable}
          ref={gridRef}
          role="grid"
          aria-label={`Data of cell ${cellName}`}
          aria-rowcount={table.rowCount + 1}
          aria-colcount={table.columnCount + 1}
          aria-multiselectable="true"
        >
          <GridHeader
            header={table.header}
            columns={table.columns}
            selection={selection}
            editing={editing}
            issues={table.issues}
            matches={matches}
            events={input.fieldEvents}
          />
          <div className={gridBody} role="rowgroup">
            {viewport.renderedRows.map(row => (
              <GridRow
                key={row}
                row={row}
                record={table.records[row + 1] ?? []}
                columns={table.columns}
                selection={selection}
                editing={editing}
                issues={table.issues}
                matches={matches}
                events={input.fieldEvents}
              />
            ))}
          </div>
        </div>
        <Tooltip label="Add row">
          <Button
            ref={addRowRef}
            className={gridAddRow}
            type="button"
            aria-label="Add row"
            onPress={input.onAddRow}
            onKeyDown={input.onAddRowKeyDown}
          >
            <span className={gridAddRowLabel}>+</span>
          </Button>
        </Tooltip>
      </div>
      <Tooltip label="Add column">
        <Button className={gridAddColumn} type="button" aria-label="Add column" onPress={onAddColumn}>
          +
        </Button>
      </Tooltip>
    </div>
  );
}

function GridHeader({
  header,
  columns,
  selection,
  editing,
  issues,
  matches,
  events
}: {
  readonly header: readonly string[];
  readonly columns: GridColumns;
  readonly selection: GridSelectionView;
  readonly editing: Editing | undefined;
  readonly issues: ReadonlyMap<string, DataIssue>;
  readonly matches: ReadonlySet<string>;
  readonly events: GridFieldEvents;
}) {
  return (
    <div className={`${gridRow} ${gridHeader}`} role="row" aria-rowindex={1}>
      <span className={gridRowHeader} role="columnheader" aria-colindex={1} aria-label="Row number">
        <span aria-hidden="true">#</span>
        <span className={css({srOnly: true})}>Row number</span>
      </span>
      {header.map((name, column) => {
        const position = {row: HEADER_ROW, column};
        const info = columns.byIndex.get(column);
        const fieldKey = `${HEADER_ROW}:${column}`;
        const activeEdit = readEditingAt(editing, position);
        return (
          <div
            key={column}
            className={gridColumnHeader}
            role="columnheader"
            aria-colindex={column + 2}
            aria-label={[name, describeColumnType(info)].filter(part => part !== '').join(', ')}
            aria-selected={checkIsInRange(selection.range, HEADER_ROW, column)}
            tabIndex={checkIsFocused(selection.focus, position) ? 0 : -1}
            data-row={HEADER_ROW}
            data-column={column}
            data-flag={issues.get(fieldKey)?.severity}
            data-match={matches.has(fieldKey)}
            onPointerDown={event => events.onPointerDown(event, position)}
            onPointerEnter={() => events.onPointerEnter(position)}
            onClick={() => events.onClick(position)}
            onDoubleClick={() => events.onEdit(position, name)}
          >
            {activeEdit !== undefined ? (
              <EditInput editing={activeEdit} type="text" events={events} />
            ) : (
              <>
                <span className={gridColumnName}>{name}</span>
                <span className={gridColumnType} title={joinSentence(explainColumnType(info))}>
                  {describeColumnType(info)}
                </span>
                <Button
                  className={gridColumnMenuButton}
                  type="button"
                  excludeFromTabOrder
                  aria-label={`Options for column ${name}`}
                  aria-haspopup="menu"
                  onPointerDown={event => event.stopPropagation()}
                  onPress={event => events.onMenu(event.target, position)}
                >
                  <Icon glyph={chevronDownGlyph} size="xs" />
                </Button>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

function GridRow({
  row,
  record,
  columns,
  selection,
  editing,
  issues,
  matches,
  events
}: {
  readonly row: number;
  readonly record: readonly string[];
  readonly columns: GridColumns;
  readonly selection: GridSelectionView;
  readonly editing: Editing | undefined;
  readonly issues: ReadonlyMap<string, DataIssue>;
  readonly matches: ReadonlySet<string>;
  readonly events: GridFieldEvents;
}) {
  const keyValue = columns.keyIndex === undefined ? undefined : record[columns.keyIndex];
  return (
    <div
      className={`${gridRow} ${gridVirtualRow}`}
      role="row"
      aria-rowindex={row + 2}
      style={{'--data-row-offset': `calc(var(--data-row-height) * ${row})`} as CSSProperties}
    >
      <span className={gridRowHeader} role="rowheader" aria-colindex={1}>
        <Button
          className={gridRowNumber}
          labelOverflow="truncates"
          type="button"
          excludeFromTabOrder
          aria-label={`Options for row ${row + 1}`}
          aria-haspopup="menu"
          onPress={event => events.onMenu(event.target, {row, column: 0})}
        >
          {row + 1}
        </Button>
      </span>
      {record.map((value, column) => {
        const fieldKey = `${row}:${column}`;
        return (
          <GridField
            key={column}
            position={{row, column}}
            value={value}
            column={columns.byIndex.get(column)}
            keyValue={keyValue}
            selection={selection}
            editing={editing}
            issue={issues.get(fieldKey)}
            isMatch={matches.has(fieldKey)}
            events={events}
          />
        );
      })}
    </div>
  );
}

function GridField({
  position,
  value,
  column,
  keyValue,
  selection,
  editing,
  issue,
  isMatch,
  events
}: {
  readonly position: GridPosition;
  readonly value: string;
  readonly column: DataColumn | undefined;
  readonly keyValue: string | undefined;
  readonly selection: GridSelectionView;
  readonly editing: Editing | undefined;
  readonly issue: DataIssue | undefined;
  readonly isMatch: boolean;
  readonly events: GridFieldEvents;
}) {
  const activeEdit = readEditingAt(editing, position);
  const isCheckbox = checkIsCheckboxValue(column, value);
  function onDoubleClick(): void {
    if (!isCheckbox) {
      events.onEdit(position, value);
    }
  }
  return (
    <div
      className={gridCell}
      role="gridcell"
      aria-colindex={position.column + 2}
      aria-selected={checkIsInRange(selection.range, position.row, position.column)}
      aria-invalid={issue?.severity === 'error' ? true : undefined}
      title={issue?.message ?? value}
      tabIndex={checkIsFocused(selection.focus, position) ? 0 : -1}
      data-row={position.row}
      data-column={position.column}
      data-align={column?.type === 'number' ? 'end' : undefined}
      data-blank={value === ''}
      data-flag={issue?.severity}
      data-match={isMatch}
      data-checkbox={isCheckbox}
      onPointerDown={event => events.onPointerDown(event, position)}
      onPointerEnter={() => events.onPointerEnter(position)}
      onClick={() => events.onClick(position)}
      onDoubleClick={onDoubleClick}
    >
      <GridValue
        position={position}
        value={value}
        column={column}
        keyValue={keyValue}
        editing={activeEdit}
        isCheckbox={isCheckbox}
        events={events}
      />
    </div>
  );
}

function GridValue({
  position,
  value,
  column,
  keyValue,
  editing,
  isCheckbox,
  events
}: {
  readonly position: GridPosition;
  readonly value: string;
  readonly column: DataColumn | undefined;
  readonly keyValue: string | undefined;
  readonly editing: Editing | undefined;
  readonly isCheckbox: boolean;
  readonly events: GridFieldEvents;
}) {
  const displayValue = column?.type === 'number' ? formatDisplayNumberText(value, 'en-US', 'source') : value;
  const restingValue = isCheckbox ? undefined : displayValue;
  return (
    <>
      {isCheckbox && (
        <CheckboxValue
          isChecked={readCheckbox(value) === true}
          label={computeCheckboxLabel(column?.name ?? '', keyValue, position.row)}
          onToggle={() => events.onToggle(position)}
        />
      )}
      {editing === undefined ? (
        restingValue
      ) : (
        <EditInput editing={editing} type={column?.type} events={events} />
      )}
    </>
  );
}

function GridToolbar({
  cellName,
  rowCount,
  search,
  flagged,
  focus,
  onSelect
}: {
  readonly cellName: string;
  readonly rowCount: number;
  readonly search: ReturnType<typeof useGridSearch>;
  readonly flagged: readonly DataIssue[];
  readonly focus: GridPosition;
  readonly onSelect: GridNavigation['select'];
}) {
  const isSearchShown = rowCount >= SEARCH_MIN_ROWS || search.query !== '';
  const isCheckShown = flagged.every(issue => issue.severity !== 'error') && flagged.length > 0;
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      search.next(event.shiftKey ? 'previous' : 'next');
    }
  }
  function goToNextFlag(): void {
    const issue = findNextFlag(flagged, focus);
    if (issue?.row !== undefined && issue.column !== undefined) {
      onSelect({row: issue.row, column: issue.column}, 'focus');
    }
  }
  return (
    <>
      {(isSearchShown || isCheckShown) && (
        <div className={gridToolbar}>
          {isSearchShown && (
            <div className={gridSearch} onKeyDown={onKeyDown}>
              <SearchField
                label={`Find in data cell ${cellName}`}
                placeholder="Find in table"
                value={search.query}
                onChange={search.onChange}
              />
            </div>
          )}
          {search.query !== '' && (
            <span className={gridMatchCount} aria-live="polite">
              {describeSearchResult(search.matches.length, search.index)}
            </span>
          )}
          {isCheckShown && (
            <Button className={gridButton} type="button" data-tone="warning" onPress={goToNextFlag}>
              {describeCheckCount(flagged.length)}
            </Button>
          )}
        </div>
      )}
    </>
  );
}

function GridImport({
  incoming,
  onImport,
  onDismiss
}: {
  readonly incoming: Incoming | undefined;
  readonly onImport: (records: GridRecords, mode: 'replace' | 'append') => void;
  readonly onDismiss: () => void;
}) {
  return (
    <>
      {incoming?.kind === 'problem' && (
        <p className={gridNote} role="alert">
          {incoming.text}{' '}
          <Button className={gridButton} type="button" onPress={onDismiss}>
            Dismiss
          </Button>
        </p>
      )}
      {incoming?.kind === 'table' && (
        <p className={gridNote} role="group" aria-label={`Import ${incoming.fileName}`}>
          {describeIncoming(incoming.fileName, incoming.records)}
          <Button className={gridButton} type="button" onPress={() => onImport(incoming.records, 'replace')}>
            Replace the table
          </Button>
          <Button className={gridButton} type="button" onPress={() => onImport(incoming.records, 'append')}>
            Add its rows
          </Button>
          <Button className={gridButton} type="button" onPress={onDismiss}>
            Cancel
          </Button>
        </p>
      )}
    </>
  );
}

function GridStatus({
  cellName,
  records,
  selection,
  columns,
  issue,
  columnHelp,
  onFixType
}: {
  readonly cellName: string;
  readonly records: GridRecords;
  readonly selection: GridSelection;
  readonly columns: GridColumns;
  readonly issue: DataIssue | undefined;
  /** The focused column's help describes where the author is, so it waits for a cell to take focus. */
  readonly columnHelp: 'hidden' | 'shown';
  readonly onFixType: (name: string, type: DataType) => void;
}) {
  const focusedColumn = columns.byIndex.get(selection.focus.column);
  const fix = issue?.fixType;
  const rowCount = records.length - 1;
  const columnCount = records[0]?.length ?? 0;
  return (
    <>
      <p className={gridStatus}>
        <GridSummary records={records} selection={selection} columns={columns} columnHelp={columnHelp} />
        {issue !== undefined && (
          <span className={gridFlagMessage} data-flag={issue.severity}>
            <DiagnosticText message={issue.message} />
          </span>
        )}
        {fix !== undefined && focusedColumn !== undefined && (
          <Button className={gridButton} type="button" onPress={() => onFixType(focusedColumn.name, fix)}>
            Make column <InlineCode>{focusedColumn.name}</InlineCode> {TYPE_LABELS[fix].toLowerCase()}
          </Button>
        )}
      </p>
      {rowCount * columnCount > LARGE_TABLE_VALUES && (
        <p className={gridNote}>{describeLargeTable(rowCount, columnCount)}</p>
      )}
      <SizeRefusalNote cellName={cellName} />
    </>
  );
}

/** A selection of several cells, summed up, or else the focused column's help once it may show. */
function GridSummary({
  records,
  selection,
  columns,
  columnHelp
}: {
  readonly records: GridRecords;
  readonly selection: GridSelection;
  readonly columns: GridColumns;
  readonly columnHelp: 'hidden' | 'shown';
}) {
  const selectedValues = listSelectedCells(records, selection).map(({value, column}) => ({
    value,
    type: readPlainColumnType(columns.byIndex.get(column))
  }));
  if (selectedValues.length > 1) {
    return <span>{summarizeSelection(selectedValues).text}</span>;
  }
  return (
    <span>
      {columnHelp === 'shown' && <ColumnHelp column={columns.byIndex.get(selection.focus.column)} />}
    </span>
  );
}

/** The focused column's type and how to import its rows, with the names an author types set as code. */
function ColumnHelp({column}: {readonly column: DataColumn | undefined}) {
  return explainColumnType(column).map((part, index) =>
    part.kind === 'code' ? <InlineCode key={index}>{part.text}</InlineCode> : part.text
  );
}

/** How the host refuses the notebook's text for its size, shown where the largest table's notes are. */
function SizeRefusalNote({cellName}: {readonly cellName: string}) {
  const sizeRefusal = useContext(SizeRefusalContext);
  if (sizeRefusal?.cellName !== cellName) {
    return undefined;
  }
  return (
    <p className={gridNote} role="status">
      <span className={gridFlagMessage} data-flag="warning">
        <DiagnosticText message={sizeRefusal.message} />
      </span>
    </p>
  );
}

function GridContextMenu({
  menu,
  id,
  header,
  columnSettings,
  columns,
  range,
  actions
}: {
  readonly menu: GridMenuState | undefined;
  readonly id: string;
  readonly header: readonly string[];
  readonly columnSettings: DataSettings;
  readonly columns: GridColumns;
  readonly range: GridSelectionView['range'];
  readonly actions: GridMenuActions;
}) {
  if (menu === undefined) {
    return null;
  }
  return (
    <Menu
      id={id}
      isOpen
      triggerRef={menu.triggerRef}
      placement="bottom start"
      autoFocus="first"
      onOpenChange={isOpen => {
        if (!isOpen) {
          actions.close();
        }
      }}
      onClose={actions.close}
      aria-label={menu.kind === 'column' ? `Column ${header[menu.column] ?? ''}` : `Row ${menu.row + 1}`}
    >
      {menu.kind === 'column' ? (
        <ColumnMenu
          column={columns.byIndex.get(menu.column)}
          columns={columnSettings}
          onColumnsChange={actions.changeColumns}
          onInsert={actions.insertColumn}
          onDelete={actions.deleteColumn}
        />
      ) : (
        <RowMenu
          rows={readMenuRows(menu.row, range)}
          onInsert={actions.insertRow}
          onDelete={actions.deleteRows}
        />
      )}
    </Menu>
  );
}

/** The input a value is typed in. A number column asks a phone for its number keys. */
function EditInput({
  editing,
  type,
  events
}: {
  readonly editing: Editing;
  readonly type: DataType | undefined;
  readonly events: Pick<GridFieldEvents, 'onEditKey' | 'onEditCommit' | 'onEditCancel'>;
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const {fieldProps} = useDraftText({
    initial: editing.value,
    readKey: events.onEditKey,
    commit: (draft, via) => events.onEditCommit(editing, draft, via),
    cancel: () => events.onEditCancel(editing)
  });
  // Typing a key starts with that key, so the caret goes after it, past anything selected. Vim's `i`
  // starts before the text.
  useLayoutEffect(() => {
    const input = inputRef.current;
    const at = editing.caret === 'start' ? 0 : (input?.value.length ?? 0);
    input?.focus({preventScroll: true});
    input?.setSelectionRange(at, at);
  }, [editing.caret]);
  return (
    <TextArea
      {...fieldProps}
      ref={inputRef}
      className={gridInput}
      rows={1}
      wrap="off"
      aria-label="Value"
      inputMode={type === 'number' ? 'decimal' : 'text'}
      enterKeyHint="next"
      autoComplete="off"
      spellCheck={false}
      onKeyDown={event => {
        event.stopPropagation();
        fieldProps.onKeyDown(event);
      }}
      onPointerDown={event => event.stopPropagation()}
    />
  );
}

/**
 * A checkbox column's value as a native checkbox, so a screen reader hears its state in the cell. The
 * cell keeps the focus, and Space or Enter on it toggles, so the box itself never takes the focus.
 */
function CheckboxValue({
  isChecked,
  label,
  onToggle
}: {
  readonly isChecked: boolean;
  readonly label: string;
  readonly onToggle: () => void;
}) {
  return (
    <Checkbox
      isSelected={isChecked}
      onChange={onToggle}
      isLabelHidden
      excludeFromTabOrder
      onMouseDownCapture={event => event.preventDefault()}
      onPointerDownCapture={event => event.preventDefault()}
    >
      {label}
    </Checkbox>
  );
}

/** A column's type, which the author can override, and whether it is the key or a fixed set. */
function ColumnMenu({
  column,
  columns,
  onColumnsChange,
  onInsert,
  onDelete
}: {
  readonly column: DataColumn | undefined;
  readonly columns: DataSettings;
  readonly onColumnsChange: (columns: DataSettings) => void;
  readonly onInsert: (side: 'before' | 'after') => void;
  readonly onDelete: () => void;
}) {
  if (column === undefined) {
    return undefined;
  }
  const override = columns.types.find(entry => entry.name === column.name)?.type;
  const isPlain = column.role === 'plain';
  return (
    <>
      <RadioMenuSection title="Type" selectedKeys={[override ?? 'automatic']}>
        <MenuItem
          id="automatic"
          isDisabled={!isPlain}
          onAction={() => onColumnsChange(setColumnType(columns, column.name, undefined))}
        >
          {`Automatic: ${TYPE_LABELS[column.inferred]}`}
        </MenuItem>
        {TYPE_CHOICES.map(type => (
          <MenuItem
            key={type}
            id={type}
            isDisabled={!isPlain}
            onAction={() => onColumnsChange(setColumnType(columns, column.name, type))}
          >
            {TYPE_LABELS[type]}
          </MenuItem>
        ))}
      </RadioMenuSection>
      <MenuSeparator />
      <CheckboxMenuSection
        aria-label="Column constraints"
        selectedKeys={column.role === 'plain' ? [] : [column.role]}
      >
        <MenuItem
          id="key"
          onAction={() =>
            onColumnsChange(setColumnKey(columns, column.name, column.role === 'key' ? 'plain' : 'key'))
          }
        >
          Key: each value is unique
        </MenuItem>
        <MenuItem
          id="set"
          onAction={() =>
            onColumnsChange(setColumnSet(columns, column.name, column.role === 'set' ? 'plain' : 'set'))
          }
        >
          One of a fixed set
        </MenuItem>
      </CheckboxMenuSection>
      <MenuSeparator />
      <MenuItem id="insert-before" onAction={() => onInsert('before')}>
        Insert column before
      </MenuItem>
      <MenuItem id="insert-after" onAction={() => onInsert('after')}>
        Insert column after
      </MenuItem>
      <MenuItem id="delete" tone="danger" onAction={onDelete}>{`Delete column ${column.name}`}</MenuItem>
    </>
  );
}

function RowMenu({
  rows,
  onInsert,
  onDelete
}: {
  readonly rows: {readonly top: number; readonly bottom: number};
  readonly onInsert: (side: 'before' | 'after') => void;
  readonly onDelete: (rows: {readonly top: number; readonly bottom: number}) => void;
}) {
  const top = Math.max(rows.top, 0);
  const count = rows.bottom - top + 1;
  return (
    <>
      <MenuItem id="insert-before" onAction={() => onInsert('before')}>
        Insert row above
      </MenuItem>
      <MenuItem id="insert-after" onAction={() => onInsert('after')}>
        Insert row below
      </MenuItem>
      <MenuItem id="delete" tone="danger" onAction={() => onDelete({top, bottom: rows.bottom})}>
        {count === 1 ? `Delete row ${top + 1}` : `Delete rows ${top + 1}–${rows.bottom + 1}`}
      </MenuItem>
    </>
  );
}

/**
 * Whether a cell of the grid has had focus, by keyboard or pointer, beside the frame's own focus
 * tracking.
 */
function useCellFocus(
  gridRef: RefObject<HTMLDivElement | null>,
  onFrameFocus: (event: FocusEvent<HTMLDivElement>) => void
) {
  const [columnHelp, setColumnHelp] = useState<'hidden' | 'shown'>('hidden');
  function onFocus(event: FocusEvent<HTMLDivElement>): void {
    onFrameFocus(event);
    if (event.target instanceof Element && event.target.closest('[role="grid"]') === gridRef.current) {
      setColumnHelp('shown');
    }
  }
  return {columnHelp, onFocus};
}

function useGridElements() {
  const frameRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const addRowRef = useRef<HTMLButtonElement>(null);
  return {frameRef, viewportRef, gridRef, addRowRef};
}

function useGridDocument(
  cellName: string,
  source: string,
  columns: DataSettings,
  onChange: (source: string, columns: DataSettings) => void,
  onVimChange: (change: Partial<VimContext>) => void,
  onProblem: (problem: string | undefined) => void
) {
  const [pending, setPending] = useState<PendingRow>('none');
  const [history, setHistory] = useState<GridHistory>(EMPTY_HISTORY);
  const table = readDataTable({...columns, name: cellName, source});
  const lexicalIssue = table.issues.find(issue => issue.code === 'data-shape' && issue.row === undefined);
  const stored = readRecords(table);
  const records = pending === 'shown' ? insertRow(stored, stored.length - 1) : stored;
  const header = records[0] ?? [];
  const rowCount = records.length - 1;
  const columnCount = records.reduce((count, record) => Math.max(count, record.length), 0);
  const issues = indexIssues(table.issues);
  const columnView: GridColumns = {
    byIndex: new Map(table.columns.map(column => [column.index, column])),
    keyIndex: table.columns.find(column => column.role === 'key')?.index,
    checkboxes: new Set(table.columns.filter(checkIsCheckboxColumn).map(column => column.index))
  };

  const flags = table.issues.filter(issue => issue.row !== undefined && issue.column !== undefined);
  const surface: GridSurfaceData = {records, header, rowCount, columnCount, issues, columns: columnView};

  function readSnapshot() {
    return {
      source: normalizeBodyLineBreaks(source, table.header.at(-1)?.to ?? source.length),
      columns
    };
  }

  function publish(nextSource: string, nextColumns: DataSettings): void {
    onProblem(undefined);
    const normalized = normalizeBodyLineBreaks(nextSource);
    onVimChange({source: normalized, columns: nextColumns});
    onChange(normalized, nextColumns);
  }

  function apply(nextRecords: GridRecords, nextColumns: DataSettings = columns): void {
    if (!checkCanSerialize()) {
      return;
    }
    const isPendingKept =
      pending === 'shown' &&
      nextRecords.length === records.length &&
      checkIsBlankRow(nextRecords, rowCount - 1);
    if (!isPendingKept) {
      setPending('none');
    }
    setHistory(current => recordHistory(current, readSnapshot()));
    publish(writeCsv(isPendingKept ? nextRecords.slice(0, -1) : nextRecords), nextColumns);
  }

  function applyToStored(nextRecords: GridRecords, nextColumns: DataSettings = columns): void {
    if (!checkCanSerialize()) {
      return;
    }
    replaceStored(nextRecords, nextColumns);
  }

  function replaceStored(nextRecords: GridRecords, nextColumns: DataSettings): void {
    setPending('none');
    setHistory(current => recordHistory(current, readSnapshot()));
    publish(writeCsv(nextRecords), nextColumns);
  }

  function checkCanSerialize(): boolean {
    if (lexicalIssue === undefined) {
      return true;
    }
    onProblem(`${lexicalIssue.message} Repair the CSV source before editing the table.`);
    return false;
  }

  function removeColumn(column: number): void {
    const nextRecords = deleteColumn(records, column);
    if ('problem' in nextRecords) {
      onProblem(nextRecords.problem);
      return;
    }
    const name = header[column];
    const nextColumns =
      name === undefined || nextRecords[0]?.includes(name) === true
        ? columns
        : dropColumnSettings(columns, name);
    apply(nextRecords, nextColumns);
  }

  function applyEdits(edits: Parameters<CellSourceView['applyEdits']>[0]): void {
    const edited = applySourceEdits({source, columns}, edits);
    setHistory(current => recordHistory(current, readSnapshot()));
    publish(edited.source, edited.columns);
  }

  /** A newer saved version's source, which starts the grid's own undo afresh. */
  function replaceSource(nextSource: string): void {
    setHistory(EMPTY_HISTORY);
    setPending('none');
    publish(nextSource, columns);
  }

  function restore(direction: 'undo' | 'redo'): void {
    onVimChange({});
    const current = readSnapshot();
    const step = direction === 'undo' ? undoHistory(history, current) : redoHistory(history, current);
    if (step === undefined) {
      return;
    }
    setHistory(step.history);
    setPending('none');
    publish(step.snapshot.source, step.snapshot.columns);
  }

  function showPending(): void {
    setPending('shown');
  }
  function discardPending(): void {
    setPending('none');
  }
  function computeIsPendingRow(row: number): boolean {
    return pending === 'shown' && row === rowCount - 1;
  }

  return {
    cellName,
    source,
    columns,
    table,
    lexicalIssue,
    stored,
    records,
    header,
    rowCount,
    columnCount,
    issues,
    columnView,
    flags,
    surface,
    pending,
    apply,
    applyToStored,
    replaceStored,
    applyEdits,
    replaceSource,
    checkCanSerialize,
    removeColumn,
    restore,
    showPending,
    discardPending,
    computeIsPendingRow: computeIsPendingRow
  };
}

/** Row line endings may normalize, but raw header names belong to the notebook file codec. */
function normalizeBodyLineBreaks(source: string, knownHeaderEnd?: number): string {
  if (!source.includes('\r')) {
    return source;
  }
  const headerEnd = knownHeaderEnd ?? readCsvHeader(source).end;
  if (source.indexOf('\r', headerEnd) === -1) {
    return source;
  }
  return source.slice(0, headerEnd) + source.slice(headerEnd).replace(/\r\n?/g, '\n');
}

function useGridSelection(
  records: GridRecords,
  rows: number,
  columns: number,
  onVimChange: (change: Partial<VimContext>) => void
) {
  const [chosen, setSelection] = useState<GridSelection>(EMPTY_SELECTION);
  const [visualRow, setVisualRow] = useState<number | undefined>(undefined);
  const [focusRevision, setFocusRevision] = useState(0);
  const focusRequest = useRef<FocusRequest | undefined>(undefined);
  const vimPending = useRef(IDLE_PENDING);
  const selection = clampRenderedSelection(clampSelection(chosen, rows, columns), records);
  if (selection !== chosen) {
    setSelection(selection);
  }
  const view: GridSelectionView = {focus: selection.focus, range: computeRange(selection)};

  function setRange(next: GridSelection): void {
    onVimChange({selection: next});
    setSelection(next);
  }
  function clearVisual(): void {
    setVisualRow(undefined);
  }
  function select(position: GridPosition, request: FocusRequest | 'select'): void {
    focusRequest.current = request === 'select' ? undefined : request;
    vimPending.current = IDLE_PENDING;
    clearVisual();
    setRange({anchor: position, focus: position});
  }
  function extend(position: GridPosition): void {
    focusRequest.current = 'focus';
    clearVisual();
    setRange({anchor: selection.anchor, focus: position});
  }
  function selectRows(fromRow: number, row: number): void {
    focusRequest.current = 'focus-in-view';
    setVisualRow(fromRow);
    setRange({anchor: {row: fromRow, column: Math.max(columns - 1, 0)}, focus: {row, column: 0}});
  }
  function selectBlock(
    at: GridPosition,
    block: readonly (readonly string[])[],
    request: FocusRequest | 'select'
  ): void {
    focusRequest.current = request === 'select' ? undefined : request;
    clearVisual();
    setRange({
      anchor: at,
      focus: {
        row: at.row + block.length - 1,
        column: at.column + computeBlockWidth(block) - 1
      }
    });
  }
  function readFocusRequest(): FocusRequest | undefined {
    return focusRequest.current;
  }
  function completeFocusRequest(): void {
    focusRequest.current = undefined;
  }
  // Focus must not replace a reveal or range that is still waiting for its React commit.
  function focusSelection(): void {
    focusRequest.current = 'focus';
    setFocusRevision(revision => revision + 1);
  }
  function readVimKey(
    event: Pick<KeyboardEvent, 'key' | 'ctrlKey'>,
    mode: GridVimMode
  ): ReturnType<typeof readGridVimKey> {
    const step = readGridVimKey(vimPending.current, event, mode);
    vimPending.current = step.pending;
    return step;
  }
  const search = useGridSearch(records, select);
  return {
    selection,
    view,
    visualRow,
    search,
    focusRevision,
    focusSelection,
    readFocusRequest,
    completeFocusRequest,
    readVimKey,
    select,
    extend,
    selectRows,
    selectBlock,
    clearVisual
  };
}

function useGridEditing(
  document: GridDocument,
  navigation: GridNavigation,
  closeMenu: () => void,
  showPending: () => void,
  onRun: () => void,
  keyBindings: ReturnType<typeof useKeyBindings>,
  onVimChange: (change: Partial<VimContext>) => void,
  focusPlace: FocusPlace
) {
  const isVim = keyBindings === 'vim';
  const [editing, setEditing] = useState<Editing | undefined>(undefined);
  const endedEdits = useRef(new WeakSet<Editing>());
  function start(position: GridPosition, value: string, caret: Caret = 'end'): void {
    onVimChange({});
    closeMenu();
    navigation.clearVisual();
    setEditing({position, value, caret});
  }
  function commit(edit: Editing, value: string): void {
    if (endedEdits.current.has(edit)) {
      return;
    }
    endedEdits.current.add(edit);
    setEditing(undefined);
    const {row, column} = edit.position;
    const previous = readCell(document.records, row, column);
    if (value === previous) {
      return;
    }
    const shouldRename =
      row === HEADER_ROW && !document.header.some((name, index) => index !== column && name === previous);
    const columns = shouldRename ? renameColumnSettings(document.columns, previous, value) : document.columns;
    document.apply(setCell(document.records, row, column, value), columns);
  }
  function cancel(edit: Editing): void {
    endedEdits.current.add(edit);
    setEditing(undefined);
    navigation.select(edit.position, 'focus');
  }
  function advance(edit: Editing, draft: string, move: 'next' | 'down' | 'previous' | 'up'): void {
    const isPendingBlank = document.computeIsPendingRow(edit.position.row) && draft === '';
    commit(edit, draft);
    const columnCount = readMoveColumnCount(document.records, edit.position, move);
    if (move === 'previous' || move === 'up') {
      navigation.select(
        moveFocus(edit.position, move, document.rowCount, columnCount, VISIBLE_ROWS),
        'focus'
      );
      return;
    }
    const next = computeAdvance(edit.position, move, document.rowCount, columnCount);
    if (next.kind === 'move') {
      navigation.select(next.position, 'focus');
      return;
    }
    if (isPendingBlank) {
      navigation.select({row: edit.position.row, column: next.position.column}, 'focus');
      return;
    }
    showPending();
    navigation.select(next.position, 'focus');
  }
  // Escape keeps the value in Vim, which leaves insert mode with what was typed, and puts it back otherwise.
  function readKey(event: KeyboardEvent<HTMLTextAreaElement>): DraftKey<EditAction> | undefined {
    if (event.defaultPrevented || event.nativeEvent.isComposing) {
      return undefined;
    }
    const action = readEditAction(event);
    if (action === undefined) {
      return undefined;
    }
    const ending = action === 'escape' && !isVim ? 'cancel' : 'commit';
    return {end: ending, via: action};
  }
  function end(edit: Editing, draft: string, via: EditAction | 'blur'): DraftCommit {
    if (via === 'blur') {
      commit(edit, draft);
      return 'closed';
    }
    if (via === 'escape' || via === 'run') {
      commit(edit, draft);
      navigation.select(edit.position, 'focus');
      if (via === 'run') {
        onRun();
      }
      return 'closed';
    }
    advance(edit, draft, via);
    return 'closed';
  }
  // A blank growth row belongs only to the current interaction, never the saved document.
  if (
    document.pending === 'shown' &&
    editing === undefined &&
    (navigation.view.focus.row !== document.rowCount - 1 || focusPlace === 'away')
  ) {
    document.discardPending();
  }
  return {editing, start, readKey, end, cancel};
}

function useGridMenus(
  gridRef: RefObject<HTMLDivElement | null>,
  doc: GridDocument,
  navigation: GridNavigation
) {
  const [menu, setMenu] = useState<GridMenuState | undefined>(undefined);
  const [focusPlace, setFocusPlace] = useState<FocusPlace>('away');
  const id = useId();
  // A virtualized row can disappear without an outside interaction for Aria to dismiss.
  useEffect(() => {
    const grid = gridRef.current;
    if (menu === undefined || grid === null) {
      return;
    }
    const anchor = menu.triggerRef.current;
    const observer = new MutationObserver(() => {
      if (anchor === null || !anchor.isConnected) {
        setMenu(undefined);
      }
    });
    observer.observe(grid, {childList: true, subtree: true});
    return () => observer.disconnect();
  }, [menu, gridRef]);
  function open(element: Element, position: GridPosition): void {
    if (element instanceof HTMLElement) {
      element.focus({preventScroll: true});
    }
    const triggerRef = {current: element};
    setMenu(
      position.row === HEADER_ROW
        ? {kind: 'column', column: position.column, triggerRef}
        : {kind: 'row', row: position.row, triggerRef}
    );
  }
  function close(): void {
    setMenu(undefined);
  }
  function focusRows(): void {
    setFocusPlace('rows');
  }
  function trackFocus(target: EventTarget | null): void {
    if (!document.hasFocus()) {
      return;
    }
    const isOnRows =
      target instanceof Element &&
      (target.closest('[role="grid"]') === gridRef.current || target.closest('[role="menu"]')?.id === id);
    setFocusPlace(isOnRows ? 'rows' : 'away');
  }
  function onFocus(event: FocusEvent<HTMLDivElement>): void {
    trackFocus(event.target);
  }
  function onBlur(event: FocusEvent<HTMLDivElement>): void {
    trackFocus(event.relatedTarget);
  }
  function appendColumn(): void {
    const column = doc.header.length;
    doc.apply(insertColumn(doc.records, column));
    navigation.select({row: HEADER_ROW, column}, 'focus');
  }
  function changeMenuColumns(next: DataSettings): void {
    close();
    doc.apply(doc.records, next);
  }
  function insertMenuColumn(side: 'before' | 'after'): void {
    const target = menu;
    if (target?.kind !== 'column') {
      return;
    }
    close();
    doc.apply(insertColumn(doc.records, target.column + (side === 'after' ? 1 : 0)));
  }
  function deleteMenuColumn(): void {
    const target = menu;
    if (target?.kind !== 'column') {
      return;
    }
    close();
    doc.removeColumn(target.column);
  }
  function insertMenuRow(side: 'before' | 'after'): void {
    const target = menu;
    if (target?.kind !== 'row') {
      return;
    }
    close();
    doc.applyToStored(insertRow(doc.stored, target.row + (side === 'after' ? 1 : 0)));
  }
  function deleteMenuRows(rows: {readonly top: number; readonly bottom: number}): void {
    close();
    doc.applyToStored(deleteRows(doc.stored, rows.top, rows.bottom));
    navigation.select(
      {row: Math.max(0, Math.min(rows.top, doc.rowCount - 2)), column: navigation.view.focus.column},
      'focus'
    );
  }
  const actions: GridMenuActions = {
    close,
    changeColumns: changeMenuColumns,
    insertColumn: insertMenuColumn,
    deleteColumn: deleteMenuColumn,
    insertRow: insertMenuRow,
    deleteRows: deleteMenuRows
  };
  return {menu, id, focusPlace, open, close, focusRows, onFocus, onBlur, actions, appendColumn};
}

function useGridViewport(
  gridRef: RefObject<HTMLDivElement | null>,
  viewportRef: RefObject<HTMLDivElement | null>,
  frameRef: RefObject<HTMLDivElement | null>,
  document: GridDocument,
  navigation: GridNavigation,
  editing: Editing | undefined,
  onViewChange: (view: CellSourceView | undefined) => void
) {
  const records = document.records;
  const {selection, focusRevision, readFocusRequest, completeFocusRequest} = navigation;
  const focus = selection.focus;
  const [rowPixels, setRowPixels] = useState<number | undefined>(undefined);
  const [scrollTop, setScrollTop] = useState(0);
  // Resize delivery only schedules work. React commits can resize the observed tree again.
  useLayoutEffect(() => {
    const row = gridRef.current?.querySelector<HTMLElement>('[role="row"]');
    if (row === undefined || row === null) {
      return;
    }
    const measured: {height: number | undefined; frame: number | undefined} = {
      height: undefined,
      frame: undefined
    };
    const update = () => {
      const height = row.getBoundingClientRect().height;
      if (height > 0 && height !== measured.height) {
        measured.height = height;
        setRowPixels(height);
      }
    };
    update();
    const observer = new ResizeObserver(() => {
      if (measured.frame === undefined) {
        measured.frame = requestAnimationFrame(() => {
          measured.frame = undefined;
          update();
        });
      }
    });
    observer.observe(row, {box: 'border-box'});
    return () => {
      observer.disconnect();
      if (measured.frame !== undefined) {
        cancelAnimationFrame(measured.frame);
      }
    };
  }, [gridRef]);
  // After a move, the focused cell comes into view, and takes the focus when a key or tap moved it.
  useLayoutEffect(() => {
    const request = readFocusRequest();
    if (request === undefined) {
      return;
    }
    if (document.columnCount === 0) {
      completeFocusRequest();
      if (request !== 'scroll' && editing === undefined) {
        frameRef.current?.querySelector<HTMLButtonElement>('[aria-label="Add column"]')?.focus();
      }
      return;
    }
    const element = prepareGridFocusTarget(viewportRef.current, rowPixels, focus, setScrollTop);
    if (element === undefined) {
      return;
    }
    completeFocusRequest();
    if (request !== 'scroll' && editing === undefined) {
      element.focus({preventScroll: true});
    }
    if (request === 'focus-in-view') {
      scrollClearOfOverlays(element.ownerDocument, element.getBoundingClientRect());
    }
  }, [
    document.columnCount,
    editing,
    focus,
    records,
    rowPixels,
    scrollTop,
    selection,
    focusRevision,
    frameRef,
    viewportRef,
    readFocusRequest,
    completeFocusRequest
  ]);
  const renderedRows = computeRenderedRows(scrollTop, rowPixels, records.length - 1, editing?.position.row);
  function onScroll(event: UIEvent<HTMLDivElement>): void {
    setScrollTop(event.currentTarget.scrollTop);
  }
  useGridSourceView(onViewChange, document, navigation, gridRef, frameRef);
  const isNarrow = useMediaQuery(`(width < ${token('breakpoints.narrow')})`);
  const tracks = computeColumnTracks(
    records,
    document.columnCount,
    document.table.columns,
    isNarrow ? HEADER_CHROME_NARROW_CH : HEADER_CHROME_CH
  );
  return {renderedRows, onScroll, tracks};
}

function useGridSourceView(
  onViewChange: (view: CellSourceView | undefined) => void,
  document: GridDocument,
  navigation: GridNavigation,
  gridRef: RefObject<HTMLDivElement | null>,
  frameRef: RefObject<HTMLDivElement | null>
): void {
  const notify = useEffectEvent(onViewChange);
  const focusGrid = useEffectEvent(() => {
    if (document.columnCount === 0) {
      frameRef.current?.querySelector<HTMLButtonElement>('[aria-label="Add column"]')?.focus();
      return;
    }
    navigation.focusSelection();
  });
  const reveal = useEffectEvent<CellSourceView['reveal']>((span, intent) => {
    if (document.columnCount === 0) {
      if (intent === 'focus') {
        focusGrid();
      } else {
        navigation.select({row: 0, column: 0}, 'select');
      }
      return;
    }
    const position = span.to === 0 ? undefined : findFieldAt(document.table, span.from);
    navigation.select(position ?? {row: 0, column: 0}, intent);
    if (intent === 'focus') {
      frameRef.current?.scrollIntoView({block: 'nearest'});
    }
  });
  const applyEdits = useEffectEvent(document.applyEdits);
  const replaceSource = useEffectEvent(document.replaceSource);
  useEffect(() => {
    notify({applyEdits, reveal, focus: focusGrid, replaceSource, readSelection: readNoSelection});
    return () => notify(undefined);
  }, []);
  const enter = useEffectEvent((entry: VimEntry) => {
    if (document.columnCount === 0) {
      focusGrid();
      return;
    }
    const column = Math.min(readEntryColumn(entry, 'field'), Math.max(document.columnCount - 1, 0));
    navigation.select(
      {row: entry.edge === 'first' ? HEADER_ROW : document.rowCount - 1, column},
      'focus-in-view'
    );
  });
  useEffect(() => {
    const grid = gridRef.current;
    if (grid === null) {
      return;
    }
    function onEnter(event: Event): void {
      enter((event as CustomEvent<VimEntry>).detail);
    }
    grid.addEventListener(VIM_ENTER_EVENT, onEnter);
    return () => grid.removeEventListener(VIM_ENTER_EVENT, onEnter);
  }, [gridRef]);
}

function useGridModeBar(
  gridRef: RefObject<HTMLDivElement | null>,
  keyBindings: ReturnType<typeof useKeyBindings>,
  focusPlace: FocusPlace,
  mode: GridVimMode,
  editing: Editing | undefined
): void {
  const isVim = keyBindings === 'vim';
  const label = editing === undefined ? mode.replace('-', ' ') : 'insert';
  useEffect(() => {
    const grid = gridRef.current;
    if (!isVim || focusPlace !== 'rows' || grid === null) {
      return;
    }
    showModeBar(grid, label);
    return () => hideModeBar(grid);
  }, [gridRef, isVim, focusPlace, label]);
}

function useGridFiles(
  document: GridDocument,
  onActionsChange: (actions: DataGridActions | undefined) => void
) {
  const [incoming, setIncoming] = useState<Incoming | undefined>(undefined);
  const [isDropping, setIsDropping] = useState(false);
  const fileRead = useRef<object | undefined>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(
    () => () => {
      fileRead.current = undefined;
    },
    []
  );
  const notify = useEffectEvent(onActionsChange);
  const exportCurrent = useEffectEvent(() => {
    const first = document.table.header[0];
    // File import treats an unquoted leading BOM as an encoding marker, not header data.
    const source =
      document.source.startsWith('\uFEFF') && first !== undefined
        ? writeCsv([[first.value]]) + document.source.slice(first.to)
        : document.source;
    const needsFinalLineBreak =
      source.length > 0 &&
      document.lexicalIssue === undefined &&
      !source.endsWith('\n') &&
      !source.endsWith('\r');
    downloadTable(needsFinalLineBreak ? `${source}\n` : source, document.cellName);
  });
  useEffect(() => {
    const input = inputRef.current;
    if (input === null) {
      throw new Error('The data grid mounted without its native file input.');
    }
    notify({chooseFile: () => input.click(), exportTable: exportCurrent});
    return () => notify(undefined);
  }, []);
  async function receiveFile(file: File): Promise<void> {
    const request = {};
    fileRead.current = request;
    let text: string;
    try {
      text = await file.text();
    } catch {
      if (fileRead.current === request) {
        setIncoming({kind: 'problem', text: `Could not read ${file.name}.`});
      }
      return;
    }
    if (fileRead.current !== request) {
      return;
    }
    const read = readTableFile(text, file.name);
    setIncoming(
      'problem' in read
        ? {kind: 'problem', text: read.problem}
        : {kind: 'table', fileName: file.name, ...read}
    );
  }
  function dismiss(): void {
    fileRead.current = undefined;
    setIncoming(undefined);
  }
  function importTable(table: GridRecords, mode: 'replace' | 'append'): void {
    dismiss();
    const records = mode === 'append' ? appendRecords(document.stored, table) : table;
    const columns =
      mode === 'append' ? document.columns : keepColumnSettings(document.columns, table[0] ?? []);
    const normalized = normalizeCheckboxRecords(records, columns, document.cellName);
    if (mode === 'replace') {
      document.replaceStored(normalized, columns);
      return;
    }
    document.applyToStored(normalized, columns);
  }
  function onSelect(files: readonly File[]): void {
    const file = files[0];
    if (file !== undefined) {
      void receiveFile(file);
    }
  }
  function onDragOver(event: DragEvent<HTMLDivElement>): void {
    if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault();
      setIsDropping(true);
    }
  }
  function onDragLeave(): void {
    setIsDropping(false);
  }
  function onDrop(event: DragEvent<HTMLDivElement>): void {
    const file = event.dataTransfer.files[0];
    if (file === undefined) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setIsDropping(false);
    void receiveFile(file);
  }
  return {incoming, isDropping, inputRef, dismiss, importTable, onSelect, onDragOver, onDragLeave, onDrop};
}

function useGridSearch(
  records: GridRecords,
  select: (position: GridPosition, request: FocusRequest) => void
) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const matches = findMatches(records, query);
  const matchKeys = new Set(matches.map(match => `${match.row}:${match.column}`));
  function onChange(value: string): void {
    setQuery(value);
    setIndex(0);
    const first = findMatches(records, value)[0];
    if (first !== undefined) {
      select(first, 'scroll');
    }
  }
  function next(direction: 'next' | 'previous'): void {
    if (matches.length === 0) {
      return;
    }
    const at = (index + (direction === 'next' ? 1 : -1) + matches.length) % matches.length;
    setIndex(at);
    const match = matches[at];
    if (match !== undefined) {
      select(match, 'scroll');
    }
  }
  return {query, index, matches, matchKeys, onChange, next};
}

function useGridInput(
  doc: GridDocument,
  navigation: GridNavigation,
  editor: GridEditing,
  gridRef: RefObject<HTMLDivElement | null>,
  addRowRef: RefObject<HTMLButtonElement | null>,
  keyBindings: ReturnType<typeof useKeyBindings>,
  resource: GridVimResource,
  onRun: () => void,
  openMenu: GridFieldEvents['onMenu'],
  showPending: () => void,
  focusPlace: FocusPlace
) {
  const {focus, range} = navigation.view;
  function addRow(): number {
    if (doc.pending === 'shown') {
      return doc.rowCount - 1;
    }
    showPending();
    return doc.rowCount;
  }
  function toggle(position: GridPosition): void {
    const isChecked = readCheckbox(readCell(doc.records, position.row, position.column)) ?? false;
    doc.apply(setCell(doc.records, position.row, position.column, String(!isChecked)));
  }
  function toggleAndSelect(position: GridPosition): void {
    toggle(position);
    navigation.select(position, 'focus');
  }
  function pasteAt(
    at: GridPosition,
    block: readonly (readonly string[])[],
    focusPolicy: 'focus' | 'preserve'
  ): void {
    if (block.length === 0) {
      return;
    }
    const body = at.row === HEADER_ROW ? block.slice(1) : block;
    const normalized = normalizeCheckboxBlock(body, at.column, doc.columnView.checkboxes);
    const normalizedBlock = at.row === HEADER_ROW ? [block[0] ?? [], ...normalized] : normalized;
    const pasted = pasteBlock(doc.records, at, normalizedBlock);
    doc.apply(pasted, followHeaderSettings(doc.columns, doc.header, pasted[0] ?? []));
    const request = focusPolicy === 'focus' ? 'focus' : readOwnedFocusIntent(gridRef.current, 'focus');
    navigation.selectBlock(at, block, request);
  }
  const pointer = useGridPointer(navigation, editor, doc);
  const vim = useGridVimCommands(
    doc,
    navigation,
    editor,
    pasteAt,
    gridRef,
    keyBindings,
    resource,
    resource.reportProblem
  );
  useGridModeBar(gridRef, keyBindings, focusPlace, vim.mode, editor.editing);
  function handleCopy(event: ClipboardEvent<HTMLDivElement>, operation: 'copy' | 'cut'): void {
    if (editor.editing !== undefined) {
      return;
    }
    event.preventDefault();
    event.clipboardData.setData('text/plain', writeTsv(copyRange(doc.records, navigation.selection)));
    if (operation === 'cut') {
      doc.apply(clearRange(doc.records, navigation.selection));
    }
  }
  function handlePaste(event: ClipboardEvent<HTMLDivElement>): void {
    if (editor.editing !== undefined) {
      return;
    }
    const block = parsePastedText(event.clipboardData.getData('text/plain'));
    if (block.length === 0) {
      return;
    }
    event.preventDefault();
    pasteAt({row: range.top, column: range.left}, block, 'focus');
  }
  function handleShortcut(event: KeyboardEvent<HTMLDivElement>, target: HTMLElement): boolean {
    const action = readGridShortcut(event);
    if (action === undefined) {
      return false;
    }
    event.preventDefault();
    switch (action) {
      case 'run':
        onRun();
        break;
      case 'undo':
      case 'redo':
        doc.restore(action);
        // History can remove the focused cell before the next shortcut.
        navigation.focusSelection();
        break;
      case 'menu':
        openMenu(target, focus);
        break;
    }
    return true;
  }
  function handleMoveBoundary(
    event: KeyboardEvent<HTMLDivElement>,
    move: ReturnType<typeof readMove>,
    columnCount: number
  ): boolean {
    if (move === 'next') {
      const advance = computeAdvance(focus, 'next', doc.rowCount, columnCount);
      if (advance.kind === 'grow') {
        if (!doc.computeIsPendingRow(focus.row)) {
          event.preventDefault();
          addRow();
          navigation.select(advance.position, 'focus');
        }
        return true;
      }
    }
    if (move === 'down' && !event.shiftKey && focus.row === doc.rowCount - 1) {
      event.preventDefault();
      addRowRef.current?.focus();
      return true;
    }
    return false;
  }
  function handleMove(event: KeyboardEvent<HTMLDivElement>): boolean {
    const move = readMove(event);
    if (move === undefined) {
      return false;
    }
    const columnCount = readMoveColumnCount(doc.records, focus, move);
    if (handleMoveBoundary(event, move, columnCount)) {
      return true;
    }
    const next = moveFocus(focus, move, doc.rowCount, columnCount, VISIBLE_ROWS);
    if (event.key === 'Tab' && checkIsFocused(focus, next)) {
      return true;
    }
    event.preventDefault();
    if (event.shiftKey && event.key !== 'Tab') {
      navigation.extend(next);
    } else {
      navigation.select(next, 'focus');
    }
    return true;
  }
  function activateField(key: string): void {
    if (checkIsCheckboxCell(doc, focus)) {
      if (key === 'Enter') {
        toggle(focus);
      }
      return;
    }
    editor.start(focus, readCell(doc.records, focus.row, focus.column));
  }
  function replaceField(key: string): void {
    if (!checkIsCheckboxCell(doc, focus)) {
      editor.start(focus, key);
      return;
    }
    const isChecked = readCheckbox(key);
    if (isChecked !== undefined) {
      doc.apply(setCell(doc.records, focus.row, focus.column, String(isChecked)));
    }
  }
  function handleCheckboxSpace(event: KeyboardEvent<HTMLDivElement>): boolean {
    if (event.key !== ' ' || !checkIsCheckboxCell(doc, focus)) {
      return false;
    }
    event.preventDefault();
    toggle(focus);
    return true;
  }
  function handleFieldKey(event: KeyboardEvent<HTMLDivElement>): void {
    if (handleCheckboxSpace(event)) {
      return;
    }
    const action = readFieldAction(event);
    if (action === undefined) {
      return;
    }
    event.preventDefault();
    switch (action) {
      case 'edit':
        activateField(event.key);
        return;
      case 'clear':
        doc.apply(clearRange(doc.records, navigation.selection));
        return;
      case 'cancel':
        navigation.select(focus, 'focus');
        return;
      case 'type':
        replaceField(event.key);
        return;
    }
  }
  function handleControlHistory(event: KeyboardEvent<HTMLElement>): boolean {
    if (event.defaultPrevented || event.nativeEvent.isComposing || editor.editing !== undefined) {
      return false;
    }
    if (!(event.target instanceof HTMLButtonElement)) {
      return false;
    }
    const direction = readControlHistory(event, keyBindings);
    if (direction === undefined) {
      return false;
    }
    event.preventDefault();
    doc.restore(direction);
    return true;
  }
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const target = readGridKeyTarget(event, editor.editing);
    if (target === undefined) {
      handleControlHistory(event);
      return;
    }
    if (keyBindings === 'vim' && vim.handleKeyDown(event)) {
      return;
    }
    if (handleShortcut(event, target)) {
      return;
    }
    if (handleMove(event)) {
      return;
    }
    handleFieldKey(event);
  }
  function handleAddRowKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (handleControlHistory(event)) {
      return;
    }
    if (event.key === 'ArrowUp' && doc.rowCount > 0) {
      event.preventDefault();
      navigation.select({row: doc.rowCount - 1, column: focus.column}, 'focus');
      return;
    }
    if (!checkIsPrintableKey(event) || event.key === ' ') {
      return;
    }
    event.preventDefault();
    const position = {row: addRow(), column: 0};
    navigation.select(position, 'scroll');
    editor.start(position, event.key);
  }
  function onCopy(event: ClipboardEvent<HTMLDivElement>): void {
    handleCopy(event, 'copy');
  }
  function onCut(event: ClipboardEvent<HTMLDivElement>): void {
    handleCopy(event, 'cut');
  }
  function onAddRow(): void {
    navigation.select({row: addRow(), column: 0}, 'focus');
  }
  const fieldEvents: GridFieldEvents = {
    ...pointer,
    onEdit: editor.start,
    onToggle: toggleAndSelect,
    onEditKey: editor.readKey,
    onEditCommit: editor.end,
    onEditCancel: editor.cancel,
    onMenu: openMenu
  };
  return {
    fieldEvents,
    onKeyDown: handleKeyDown,
    onCopy,
    onCut,
    onPaste: handlePaste,
    onAddRow,
    onAddRowKeyDown: handleAddRowKeyDown
  };
}

function useGridPointer(navigation: GridNavigation, editor: GridEditing, document: GridDocument) {
  const pointer = useRef<{type: string; isDragging: boolean}>({type: 'mouse', isDragging: false});
  function onPointerDown(event: PointerEvent<HTMLElement>, position: GridPosition): void {
    pointer.current.type = event.pointerType;
    if (event.pointerType !== 'mouse' || event.button !== 0) {
      return;
    }
    if (event.shiftKey) {
      navigation.extend(position);
      return;
    }
    pointer.current.isDragging = true;
    navigation.select(position, 'focus');
    function stop(): void {
      pointer.current.isDragging = false;
      window.removeEventListener('pointerup', stop);
    }
    window.addEventListener('pointerup', stop);
  }
  function onPointerEnter(position: GridPosition): void {
    if (pointer.current.isDragging) {
      navigation.extend(position);
    }
  }
  function onClick(position: GridPosition): void {
    if (pointer.current.type === 'mouse') {
      return;
    }
    const {focus, range} = navigation.view;
    const isSelected =
      checkIsFocused(focus, position) && range.top === range.bottom && range.left === range.right;
    if (isSelected && !checkIsCheckboxCell(document, position)) {
      editor.start(position, readCell(document.records, position.row, position.column));
      return;
    }
    navigation.select(position, 'focus');
  }
  return {onPointerDown, onPointerEnter, onClick};
}

function useGridVimResource() {
  const [problem, setProblem] = useState<string | undefined>(undefined);
  function onProblem(nextProblem: string | undefined): void {
    setProblem(nextProblem);
  }
  function dismissProblem(): void {
    setProblem(undefined);
  }
  const workRef = useRef<VimWork | undefined>(undefined);
  const [wake, setWake] = useState(0);

  function noteChange(change: Partial<VimContext>): void {
    const work = workRef.current;
    if (work === undefined || work.isRetired || work.context === undefined) {
      return;
    }
    if (work.phase !== 'running') {
      work.owner = {};
    }
    work.context = {...work.context, ...change};
  }

  function getWork(context: VimContext): VimWork {
    const known = workRef.current;
    if (known !== undefined && !known.isRetired) {
      return known;
    }
    workRef.current = {
      context,
      owner: {},
      queue: [],
      register: readVim()?.register,
      phase: 'idle',
      isRequested: false,
      isFailed: false,
      isRetired: false,
      onReady: undefined,
      onFailure: undefined,
      onTurn: () => setWake(value => value + 1)
    };
    const work = workRef.current;
    work.onReady = module => {
      const active = workRef.current;
      if (active === undefined || active !== work || active.isRetired) {
        return;
      }
      active.register = module;
      setWake(value => value + 1);
    };
    work.onFailure = () => {
      const active = workRef.current;
      if (active === undefined || active !== work || active.isRetired) {
        return;
      }
      active.isFailed = true;
      active.queue.length = 0;
      active.onReady = undefined;
      active.onFailure = undefined;
      active.onTurn = undefined;
      onProblem(
        "Vim couldn't load its shared register. No waiting row commands were applied. Reload the page, or turn off Vim key bindings in Settings."
      );
      discardVimRegisterTurns(active);
    };
    return work;
  }

  function start(work: VimWork): void {
    if (work.isRequested || work.isRetired || work.register !== undefined) {
      return;
    }
    work.isRequested = true;
    void loadVim().then(
      ({register}) => work.onReady?.(register),
      () => work.onFailure?.()
    );
  }

  function retire(expected: VimWork): void {
    const work = workRef.current;
    if (work === undefined || work !== expected) {
      return;
    }
    work.isRetired = true;
    work.queue.length = 0;
    work.context = undefined;
    work.register = undefined;
    work.onReady = undefined;
    work.onFailure = undefined;
    work.onTurn = undefined;
    workRef.current = undefined;
    discardVimRegisterTurns(work);
  }

  function prepare(context: VimContext): () => void {
    const work = getWork(context);
    start(work);
    return () => retire(work);
  }

  function enqueue(
    context: VimContext,
    request: VimInput | undefined,
    execute: VimExecute
  ): 'queued' | 'unavailable' {
    const work = getWork(context);
    if (work.isFailed) {
      onProblem(
        "Vim's shared register is unavailable. Reload the page, or turn off Vim key bindings in Settings."
      );
      return 'unavailable';
    }
    onProblem(undefined);
    if (request !== undefined) {
      work.queue.push(request.kind === 'yank' ? request : {...request, owner: work.owner});
      enqueueVimRegisterTurn(work);
    }
    start(work);
    drain(work, execute);
    setWake(value => value + 1);
    return 'queued';
  }

  function processRequest(
    work: VimWork,
    register: VimRegisterModule,
    request: VimRequest,
    execute: VimExecute
  ): 'continue' | 'commit' {
    if (request.kind === 'yank') {
      register.writeVimLines(request.text, 'yank');
      showVimMessage(document, `${request.lineCount} ${request.lineCount === 1 ? 'line' : 'lines'} yanked`);
      return 'continue';
    }
    if (request.owner !== work.owner) {
      onProblem(
        'The table or selection changed before the Vim row command was ready. That command was canceled.'
      );
      return 'continue';
    }
    work.phase = 'running';
    const result = execute(request.command, register);
    work.phase = result === 'updated' ? 'commit' : 'idle';
    return work.phase === 'commit' ? 'commit' : 'continue';
  }

  function drain(work: VimWork, execute: VimExecute): void {
    const register = work.register;
    if (register === undefined || work.phase !== 'idle') {
      return;
    }
    while (checkOwnsVimRegisterTurn(work) && work.queue.length > 0) {
      const request = work.queue.shift();
      if (request === undefined || processRequest(work, register, request, execute) === 'commit') {
        return;
      }
      completeVimRegisterTurn(work);
    }
  }

  function flush(context: VimContext, execute: VimExecute): void {
    const work = workRef.current;
    if (work === undefined || work.isRetired) {
      return;
    }
    if (work.context !== undefined && !sameVimContext(work.context, context)) {
      work.owner = {};
    }
    work.context = context;
    if (work.phase === 'commit') {
      completeVimRegisterTurn(work);
    }
    work.phase = 'idle';
    drain(work, execute);
  }

  return {wake, problem, reportProblem: onProblem, dismissProblem, noteChange, prepare, enqueue, flush};
}

function useGridVimCommands(
  doc: GridDocument,
  navigation: GridNavigation,
  editor: GridEditing,
  pasteAt: (
    at: GridPosition,
    block: readonly (readonly string[])[],
    focusPolicy: 'focus' | 'preserve'
  ) => void,
  gridRef: RefObject<HTMLDivElement | null>,
  keyBindings: ReturnType<typeof useKeyBindings>,
  resource: GridVimResource,
  onProblem: (problem: string | undefined) => void
) {
  const isVim = keyBindings === 'vim';
  const mode: GridVimMode = isVim && navigation.visualRow !== undefined ? 'visual-line' : 'normal';
  const {focus, range} = navigation.view;
  const {cellName, source, columns} = doc;
  const selection = navigation.selection;
  const wake = resource.wake;

  function selectRow(row: number): void {
    if (navigation.visualRow !== undefined && mode === 'visual-line') {
      navigation.selectRows(navigation.visualRow, row);
      return;
    }
    navigation.select({row, column: focus.column}, 'focus-in-view');
  }
  function leaveByVim(move: GridVimMove, count: number | undefined): boolean {
    if (count !== undefined || mode !== 'normal') {
      return false;
    }
    const edge = readNeighborEdge(move, focus.row, doc.rowCount);
    const grid = gridRef.current;
    if (edge === undefined || grid === null) {
      return false;
    }
    moveToNeighborCell(grid, edge, {unit: 'field', index: focus.column});
    return true;
  }
  function moveByVim(move: GridVimMove, count: number | undefined): void {
    if (leaveByVim(move, count)) {
      return;
    }
    const next = computeVimMove(focus, move, count ?? 1, doc.rowCount, doc.columnCount);
    if (navigation.visualRow !== undefined && mode === 'visual-line') {
      navigation.selectRows(navigation.visualRow, next.row);
      return;
    }
    navigation.select(next, 'focus-in-view');
  }
  function editByVim(start: 'caret-start' | 'caret-end' | 'cleared'): void {
    if (checkIsCheckboxCell(doc, focus)) {
      return;
    }
    const value = start === 'cleared' ? '' : readCell(doc.records, focus.row, focus.column);
    editor.start(focus, value, start === 'caret-start' ? 'start' : 'end');
  }
  function clearField(): void {
    if (readCell(doc.records, focus.row, focus.column) !== '') {
      doc.apply(clearRange(doc.records, {anchor: focus, focus}));
    }
  }
  function openRow(side: 'below' | 'above'): void {
    if (focus.row === HEADER_ROW && side === 'above') {
      return;
    }
    const at = Math.min(side === 'below' ? focus.row + 1 : focus.row, doc.stored.length - 1);
    doc.applyToStored(insertRow(doc.stored, at));
    const position = {row: at, column: 0};
    navigation.select(position, 'focus-in-view');
    editor.start(position, '');
  }
  function toggleVisualLine(): void {
    if (mode === 'visual-line') {
      navigation.select(focus, 'focus');
      return;
    }
    navigation.selectRows(focus.row, focus.row);
  }
  function readRows(count: number): {readonly top: number; readonly bottom: number} | undefined {
    const top = mode === 'visual-line' ? Math.max(range.top, 0) : focus.row;
    const bottom = Math.min(
      mode === 'visual-line' ? range.bottom : focus.row + count - 1,
      doc.stored.length - 2
    );
    return top === HEADER_ROW || top > bottom ? undefined : {top, bottom};
  }
  function deleteVimRows(count: number, register: VimRegisterModule): void {
    const rows = readRows(count);
    if (rows === undefined) {
      if (doc.computeIsPendingRow(focus.row)) {
        doc.discardPending();
      }
      navigation.select(focus, readOwnedFocusIntent(gridRef.current, 'focus'));
      return;
    }
    register.writeVimLines(writeTsv(doc.stored.slice(rows.top + 1, rows.bottom + 2)), 'delete');
    doc.applyToStored(deleteRows(doc.stored, rows.top, rows.bottom));
    const lastLeft = doc.stored.length - 2 - (rows.bottom - rows.top + 1);
    navigation.select(
      {row: Math.max(Math.min(rows.top, lastLeft), HEADER_ROW), column: focus.column},
      readOwnedFocusIntent(gridRef.current, 'focus-in-view')
    );
  }
  function pasteLines(
    side: 'below' | 'above',
    block: readonly (readonly string[])[]
  ): 'updated' | 'unchanged' {
    if (block.length === 0 || (focus.row === HEADER_ROW && side === 'above')) {
      return 'unchanged';
    }
    const at = Math.min(side === 'below' ? focus.row + 1 : focus.row, doc.stored.length - 1);
    const inserted = insertRows(doc.stored, at, normalizeCheckboxBlock(block, 0, doc.columnView.checkboxes));
    if ('problem' in inserted) {
      onProblem(describeRowPasteProblem(inserted.problem));
      return 'unchanged';
    }
    doc.applyToStored(inserted);
    navigation.select(
      {row: at, column: focus.column},
      readOwnedFocusIntent(gridRef.current, 'focus-in-view')
    );
    return 'updated';
  }
  function pasteRows(side: 'below' | 'above', registerModule: VimRegisterModule): 'updated' | 'unchanged' {
    const register = registerModule.readVimRegister();
    if (register === undefined) {
      return 'unchanged';
    }
    const block = parsePastedText(register.text);
    if (register.isLinewise) {
      return pasteLines(side, block);
    }
    pasteAt(focus, block, 'preserve');
    return 'updated';
  }
  function executeMutation(
    command: Exclude<RegisterCommand, {kind: 'yank-rows'}>,
    register: VimRegisterModule
  ): 'updated' | 'unchanged' {
    if (!doc.checkCanSerialize()) {
      return 'unchanged';
    }
    if (command.kind === 'delete-rows') {
      deleteVimRows(command.count, register);
      return 'updated';
    }
    return pasteRows(command.side, register);
  }
  function queue(command: RegisterCommand): void {
    const context: VimContext = {cellName, source, columns, selection};
    if (command.kind !== 'yank-rows') {
      resource.enqueue(context, {kind: 'change', command}, executeMutation);
      return;
    }
    const rows = readRows(command.count);
    const request: VimInput | undefined =
      rows === undefined
        ? undefined
        : {
            kind: 'yank',
            text: writeTsv(doc.stored.slice(rows.top + 1, rows.bottom + 2)),
            lineCount: rows.bottom - rows.top + 1
          };
    if (resource.enqueue(context, request, executeMutation) === 'unavailable') {
      return;
    }
    if (mode === 'visual-line') {
      navigation.select({row: rows?.top ?? focus.row, column: focus.column}, 'focus-in-view');
    }
  }

  function runEditCommand(
    command: Extract<GridVimCommand, {kind: 'edit' | 'clear' | 'open-row' | 'visual-line'}>
  ): void {
    switch (command.kind) {
      case 'edit':
        return editByVim(command.start);
      case 'clear':
        return clearField();
      case 'open-row':
        return openRow(command.side);
      case 'visual-line':
        return toggleVisualLine();
    }
  }
  function runCommand(command: GridVimCommand): void {
    if (isRegisterCommand(command)) {
      queue(command);
      return;
    }
    if (command.kind === 'undo' || command.kind === 'redo') {
      doc.restore(command.kind);
      navigation.focusSelection();
      return;
    }
    if (command.kind === 'move') {
      moveByVim(command.move, command.count);
      return;
    }
    if (command.kind === 'go-to-row') {
      selectRow(computeVimRow(command.row, doc.rowCount));
      return;
    }
    runEditCommand(command);
  }
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): boolean {
    if (event.metaKey || event.altKey) {
      return false;
    }
    const step = navigation.readVimKey(event, mode);
    if (!step.isHandled) {
      return false;
    }
    event.preventDefault();
    if (step.command !== undefined) {
      runCommand(step.command);
    }
    return true;
  }
  const prepare = useEffectEvent(() => resource.prepare({cellName, source, columns, selection}));
  useEffect(() => {
    if (!isVim) {
      return;
    }
    return prepare();
  }, [isVim]);
  const flush = useEffectEvent(() => resource.flush({cellName, source, columns, selection}, executeMutation));
  // Each queued mutation finishes its React commit before the next reads the resulting table.
  useLayoutEffect(() => {
    if (isVim) {
      flush();
    }
  }, [isVim, cellName, source, columns, selection, wake]);
  return {mode, handleKeyDown};
}

/*
 * Helpers.
 */

function computeRenderedRows(
  scrollTop: number,
  rowPixels: number | undefined,
  rows: number,
  editingRow: number | undefined
): readonly number[] {
  const first = rowPixels === undefined ? 0 : Math.max(0, Math.floor(scrollTop / rowPixels) - OVERSCAN_ROWS);
  const end = rowPixels === undefined ? VISIBLE_ROWS : Math.ceil(scrollTop / rowPixels) + VISIBLE_ROWS;
  const last = Math.min(rows, end + OVERSCAN_ROWS);
  const visible = Array.from({length: last - first}, (_, offset) => first + offset);
  if (
    editingRow !== undefined &&
    editingRow >= 0 &&
    editingRow < rows &&
    (editingRow < first || editingRow >= last)
  ) {
    visible.push(editingRow);
    visible.sort((left, right) => left - right);
  }
  return visible;
}

/**
 * Returns a focus target only after its virtualized row is mounted and scrolled into view.
 * @sideEffect Scrolls the viewport and updates its stored position.
 */
function prepareGridFocusTarget(
  viewport: HTMLDivElement | null,
  rowPixels: number | undefined,
  focus: GridPosition,
  onScrollTop: (scrollTop: number) => void
): HTMLElement | undefined {
  if (viewport === null || rowPixels === undefined) {
    return undefined;
  }
  const nextTop = computeScrollToRow(focus.row, viewport.scrollTop, viewport.clientHeight, rowPixels);
  if (nextTop !== viewport.scrollTop) {
    viewport.scrollTop = nextTop;
    onScrollTop(nextTop);
    return undefined;
  }
  const element = viewport.querySelector<HTMLElement>(
    `[data-row="${focus.row}"][data-column="${focus.column}"]`
  );
  if (element === null) {
    return undefined;
  }
  scrollColumnIntoView(viewport, element);
  return element;
}

/** @sideEffect Reads current focus so deferred grid work cannot reclaim a newer surface. */
function readOwnedFocusIntent(grid: HTMLElement | null, intent: FocusRequest): FocusRequest | 'select' {
  const hasFocus =
    grid !== null && grid.ownerDocument.hasFocus() && grid.contains(grid.ownerDocument.activeElement);
  return hasFocus ? intent : 'select';
}

function checkIsFocused(focus: GridPosition, position: GridPosition): boolean {
  return focus.row === position.row && focus.column === position.column;
}

/** Ragged source stays editable, so its focus must name a field that is actually rendered. */
function clampRenderedSelection(selection: GridSelection, records: GridRecords): GridSelection {
  const lastColumn = Math.max(0, (records[selection.focus.row + 1]?.length ?? 0) - 1);
  if (selection.focus.column <= lastColumn) {
    return selection;
  }
  const focus = {row: selection.focus.row, column: lastColumn};
  return {
    anchor: checkIsFocused(selection.anchor, selection.focus) ? focus : selection.anchor,
    focus
  };
}
function readEditingAt(editing: Editing | undefined, position: GridPosition): Editing | undefined {
  return editing !== undefined && checkIsFocused(editing.position, position) ? editing : undefined;
}
function checkIsCheckboxCell(document: GridDocument, position: GridPosition): boolean {
  return (
    position.row !== HEADER_ROW &&
    checkIsCheckboxValue(
      document.columnView.byIndex.get(position.column),
      readCell(document.records, position.row, position.column)
    )
  );
}
function checkIsCheckboxValue(column: DataColumn | undefined, value: string): boolean {
  return (
    column !== undefined &&
    checkIsCheckboxColumn(column) &&
    (value === '' || readCheckbox(value) !== undefined)
  );
}
function readPlainColumnType(column: DataColumn | undefined): DataType | undefined {
  return column?.role === 'plain' ? column.type : undefined;
}
function describeSearchResult(count: number, index: number): string {
  return count === 0 ? 'No matches' : `${Math.min(index + 1, count)} of ${count}`;
}
function readMenuRows(
  row: number,
  range: GridSelectionView['range']
): {readonly top: number; readonly bottom: number} {
  return row >= range.top && row <= range.bottom ? range : {top: row, bottom: row};
}
function findNextFlag(flagged: readonly DataIssue[], focus: GridPosition): DataIssue | undefined {
  return (
    flagged.find(
      issue => (issue.row ?? 0) > focus.row || (issue.row === focus.row && (issue.column ?? 0) > focus.column)
    ) ?? flagged[0]
  );
}
function describeRowPasteProblem({
  row,
  actual,
  expected
}: {
  readonly row: number;
  readonly actual: number;
  readonly expected: number;
}): string {
  return `Pasted row ${row} has ${actual} ${actual === 1 ? 'value' : 'values'}, and this table has ${expected} ${expected === 1 ? 'column' : 'columns'}. Nothing was pasted.`;
}
function readMoveColumnCount(records: GridRecords, position: GridPosition, move: GridMove): number {
  let row = position.row;
  if (move === 'grid-end') {
    row = records.length - 2;
  } else if (move === 'previous' && position.column === 0) {
    row -= 1;
  }
  return Math.max(1, records[row + 1]?.length ?? records[0]?.length ?? 0);
}
function readNeighborEdge(move: GridVimMove, row: number, rows: number): 'next' | 'previous' | undefined {
  if (move === 'down' && row === rows - 1) {
    return 'next';
  }
  if (move === 'up' && row === HEADER_ROW) {
    return 'previous';
  }
  return undefined;
}
function isRegisterCommand(command: GridVimCommand): command is RegisterCommand {
  return command.kind === 'delete-rows' || command.kind === 'yank-rows' || command.kind === 'paste';
}
function readGridKeyTarget(
  event: KeyboardEvent<HTMLDivElement>,
  editing: Editing | undefined
): HTMLElement | undefined {
  if (event.defaultPrevented || event.nativeEvent.isComposing || editing !== undefined) {
    return undefined;
  }
  const target = event.target;
  return target instanceof HTMLElement && target.dataset.row !== undefined ? target : undefined;
}
function readModifiedGridShortcut(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey'>
): 'run' | 'undo' | 'redo' | undefined {
  if (event.key === 'Enter') {
    return 'run';
  }
  switch (event.key.toLowerCase()) {
    case 'z':
      return event.shiftKey ? 'redo' : 'undo';
    case 'y':
      return 'redo';
    default:
      return undefined;
  }
}

function isHistoryAction(action: string | undefined): action is 'undo' | 'redo' {
  return action === 'undo' || action === 'redo';
}

function readControlHistory(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
  keyBindings: ReturnType<typeof useKeyBindings>
): 'undo' | 'redo' | undefined {
  if (keyBindings === 'vim' && !event.metaKey && !event.altKey) {
    const kind = readGridVimKey(IDLE_PENDING, event, 'normal').command?.kind;
    if (isHistoryAction(kind)) {
      return kind;
    }
  }
  if (!event.ctrlKey && !event.metaKey) {
    return undefined;
  }
  const action = readModifiedGridShortcut(event);
  return isHistoryAction(action) ? action : undefined;
}
function readGridShortcut(
  event: KeyboardEvent<HTMLDivElement>
): 'run' | 'undo' | 'redo' | 'menu' | undefined {
  if (event.metaKey || event.ctrlKey) {
    const action = readModifiedGridShortcut(event);
    if (action !== undefined) {
      return action;
    }
  }
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
    return 'menu';
  }
  return undefined;
}
function checkIsPrintableKey(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey'>): boolean {
  return event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey;
}
function readFieldAction(
  event: KeyboardEvent<HTMLDivElement>
): 'edit' | 'clear' | 'cancel' | 'type' | undefined {
  switch (event.key) {
    case 'Enter':
    case 'F2':
      return 'edit';
    case 'Delete':
    case 'Backspace':
      return 'clear';
    case 'Escape':
      return 'cancel';
    default:
      return checkIsPrintableKey(event) ? 'type' : undefined;
  }
}
function readEditAction(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey'>
): EditAction | undefined {
  if (event.key === 'Enter') {
    if (event.metaKey || event.ctrlKey) {
      return 'run';
    }
    return event.shiftKey ? 'up' : 'down';
  }
  if (event.key === 'Escape') {
    return 'escape';
  }
  if (event.key === 'Tab') {
    return event.shiftKey ? 'previous' : 'next';
  }
  return undefined;
}

/** @sideEffect Starts a download in the browser. */
function downloadTable(source: string, cellName: string): void {
  const url = URL.createObjectURL(new Blob([source], {type: 'text/csv'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${cellName}.csv`;
  link.click();
  // The click hands the file to the browser before this task releases its URL.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function sameSelection(left: GridSelection, right: GridSelection): boolean {
  return (
    left.anchor.row === right.anchor.row &&
    left.anchor.column === right.anchor.column &&
    left.focus.row === right.focus.row &&
    left.focus.column === right.focus.column
  );
}

function sameColumnSettings(left: DataSettings, right: DataSettings): boolean {
  if (left === right) {
    return true;
  }
  if (
    left.key !== right.key ||
    left.set.length !== right.set.length ||
    left.types.length !== right.types.length
  ) {
    return false;
  }
  return (
    left.set.every((name, index) => name === right.set[index]) &&
    left.types.every((entry, index) => {
      const other = right.types[index];
      return other !== undefined && entry.name === other.name && entry.type === other.type;
    })
  );
}

function sameVimContext(left: VimContext, right: VimContext): boolean {
  return (
    left.cellName === right.cellName &&
    left.source === right.source &&
    sameColumnSettings(left.columns, right.columns) &&
    sameSelection(left.selection, right.selection)
  );
}

function clampSelection(selection: GridSelection, rows: number, columns: number): GridSelection {
  const next = {
    anchor: clampPosition(selection.anchor, rows, columns),
    focus: clampPosition(selection.focus, rows, columns)
  };
  return sameSelection(selection, next) ? selection : next;
}

/** Each issue by the grid cell it is in, `row:column`. */
function indexIssues(issues: readonly DataIssue[]): ReadonlyMap<string, DataIssue> {
  return new Map(
    issues.flatMap(issue =>
      issue.row === undefined || issue.column === undefined
        ? []
        : [[`${issue.row}:${issue.column}`, issue] as const]
    )
  );
}

/**
 * The grid's column tracks: the row numbers, then each column as wide as its longest value, within bounds.
 */
function computeColumnTracks(
  records: GridRecords,
  columnCount: number,
  columns: readonly DataColumn[],
  headerChromeCh: number
): string {
  const [header = [], ...rows] = records;
  const widths = Array.from({length: columnCount}, (_, index) => {
    const name = header[index];
    const label = describeColumnType(columns.find(column => column.index === index));
    const longest = rows.reduce((most, row) => Math.max(most, row[index]?.length ?? 0), 0);
    // The header holds its name, its type in a smaller face, and its menu button.
    const headerWidth = name === undefined ? 0 : name.length + Math.ceil(label.length * 0.9) + headerChromeCh;
    return Math.min(MAX_COLUMN_CH, Math.max(MIN_COLUMN_CH, longest + 2, headerWidth));
  });
  return [rowHeaderWidth, ...widths.map(width => `${width}ch`)].join(' ');
}

/** A checkbox's name: its column and the row's key, as "Saturn, rings", or its row's number without a key. */
function computeCheckboxLabel(columnName: string, key: string | undefined, row: number): string {
  return key === undefined || key === '' ? `${columnName}, row ${row + 1}` : `${key}, ${columnName}`;
}

function describeColumnType(column: DataColumn | undefined): string {
  if (column === undefined) {
    return '';
  }
  if (column.role === 'key') {
    return 'Key';
  }
  return column.role === 'set' ? 'one of' : TYPE_LABELS[column.type];
}

/**
 * `Row[name]` names any column's type, whatever its header, while a key or set alias exists only for a
 * header that is already a name. The sentence is parts, so the status line sets identifiers as code and
 * the header tooltip joins the same words as plain text.
 */
function explainColumnType(column: DataColumn | undefined): readonly SentencePart[] {
  if (column === undefined) {
    return [];
  }
  const valueType = {kind: 'code', text: `Row[${JSON.stringify(column.name)}]`} as const;
  if (column.role === 'key') {
    const lookups = ['byKey', computeKeyLookupName(column.name)].filter(name => name !== undefined);
    return [
      {kind: 'text', text: 'Import '},
      {kind: 'code', text: 'rows'},
      {kind: 'text', text: ' for the whole table, or '},
      ...lookups.flatMap((name, index): readonly SentencePart[] =>
        index === 0
          ? [{kind: 'code', text: name}]
          : [
              {kind: 'text', text: ' or '},
              {kind: 'code', text: name}
            ]
      ),
      {kind: 'text', text: ` to look up a row by its unique ${column.name}.`}
    ];
  }
  if (column.role === 'set') {
    return [
      {
        kind: 'text',
        text: `Each ${column.name} is one of a fixed set: the values this column holds. Its type is `
      },
      valueType,
      {kind: 'text', text: '.'}
    ];
  }
  // A blank checkbox is unchecked, so it needs no mention.
  const isBlankNamed = column.hasBlank && column.type !== 'boolean';
  return [
    {
      kind: 'text',
      text: `Each ${column.name} is ${TYPE_WORDS[column.type]}${isBlankNamed ? ', or blank' : ''}. Its type is `
    },
    valueType,
    {kind: 'text', text: '.'}
  ];
}

function joinSentence(parts: readonly SentencePart[]): string {
  return parts.map(part => part.text).join('');
}

/** Whether a column shows checkboxes: a plain column typed as one, since a key or set is text. */
function checkIsCheckboxColumn(column: DataColumn): boolean {
  return column.role === 'plain' && column.type === 'boolean';
}

/** A table about to be stored, with each value in a checkbox column written as `true` or `false`. */
function normalizeCheckboxRecords(
  records: GridRecords,
  columns: DataSettings,
  cellName: string
): GridRecords {
  const [header = [], ...rows] = records;
  const table = readDataTable({...columns, name: cellName, source: writeCsv(records)});
  const checkboxColumns = new Set(
    table.columns.filter(column => checkIsCheckboxColumn(column)).map(column => column.index)
  );
  return [header, ...normalizeCheckboxBlock(rows, 0, checkboxColumns)];
}

function describeIncoming(fileName: string, records: GridRecords): string {
  const rows = records.length - 1;
  return `${fileName}: ${formatCount(rows, 'row', 'rows')} and ${formatCount(records[0]?.length ?? 0, 'column', 'columns')}.`;
}

function describeLargeTable(rowCount: number, columnCount: number): string {
  const values = formatCount(rowCount * columnCount, 'value', 'values');
  return `This table holds ${values}, ${formatCount(rowCount, 'row', 'rows')} by ${formatCount(columnCount, 'column', 'columns')}. Each edit checks the table’s values.`;
}

function formatCount(count: number, one: string, many: string): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

function describeCheckCount(count: number): string {
  return count === 1 ? '1 value to check' : `${count} values to check`;
}

function clampPosition(position: GridPosition, rowCount: number, columnCount: number): GridPosition {
  return {
    row: Math.min(position.row, rowCount - 1),
    column: Math.max(0, Math.min(position.column, columnCount - 1))
  };
}

/** Where the grid scrolls so `row` shows below the sticky header, or where it is when it already does. */
function computeScrollToRow(
  row: number,
  scrollTop: number,
  viewportHeight: number,
  rowPixels: number
): number {
  if (row < 0) {
    return scrollTop;
  }
  const top = row * rowPixels;
  // The header covers the top row of the frame.
  const visibleHeight = viewportHeight - rowPixels;
  if (top < scrollTop) {
    return top;
  }
  return top + rowPixels > scrollTop + visibleHeight ? top + rowPixels - visibleHeight : scrollTop;
}

/** Scrolls the frame sideways so `cell` shows past the sticky row numbers. */
function scrollColumnIntoView(viewport: HTMLElement, cell: HTMLElement): void {
  const frame = viewport.getBoundingClientRect();
  const box = cell.getBoundingClientRect();
  const rowHeader = viewport.querySelector<HTMLElement>('[role="rowheader"], [role="columnheader"]');
  const stickyWidth = rowHeader?.getBoundingClientRect().width ?? 0;
  if (box.left < frame.left + stickyWidth) {
    viewport.scrollLeft -= frame.left + stickyWidth - box.left;
    return;
  }
  if (box.right > frame.right) {
    viewport.scrollLeft += box.right - frame.right;
  }
}

/** A grid's selection is of fields, not of source offsets, so a rebuild has none to restore. */
function readNoSelection(): undefined {
  return undefined;
}
