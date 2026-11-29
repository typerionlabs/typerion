import type {TableMatch, TablePage} from '@typerionlabs/runtime';
import {Checkbox, NativeButton, Radio, RadioGroup} from '@typerionlabs/ui';
import {useRef, useState} from 'react';
import type {KeyboardEvent, PointerEvent, ReactNode} from 'react';

import type {PickOutcome} from '#/DataTable.tsx';
import type {TablePicks} from '#/runStates.ts';
import {
  computeHeaderPick,
  describeDropped,
  describeMatchedSelection,
  describeSelection,
  describeWidestSelection,
  joinSentences,
  releaseKeptPicks,
  selectRange,
  toggleMatchRow,
  toggleRow
} from '#/tableState.ts';
import type {TableAsk} from '#/tableState.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** Selection owners supply the table's pick cells without owning its query or value columns. */
export type RowSelectionParts = {
  readonly wrapTable?: (table: ReactNode) => ReactNode;
  readonly header: ReactNode;
  readonly renderRow: (row: {
    readonly rowId: string | undefined;
    readonly rowIndex: number;
    readonly name: string;
    readonly children: ReactNode;
  }) => ReactNode;
  readonly notePress?: (event: PointerEvent | KeyboardEvent) => void;
  readonly footer: ReactNode;
};

/** Whether a press acts on its own row or column, or reaches from the last one, as Shift does. */
export type PressReach = 'one' | 'add';

/*
 * Constants.
 */

const PICKS_REFUSED = 'Too many rows to pick at once. Narrow the filter first.';
const NO_ROWS: readonly string[] = [];

/*
 * Components.
 */

/** One current-page radio group keeps a tab stop even when its selected row is on another page. */
export function SingleRowSelection({
  label,
  rowId,
  shownIds,
  pageKey,
  keptIds,
  dropped,
  totalRowCount,
  isExternal,
  isReadOnly,
  hasFrozenColumns,
  onPick,
  children
}: {
  label: string;
  rowId: string | undefined;
  shownIds: readonly string[] | undefined;
  pageKey: string;
  keptIds: readonly string[] | undefined;
  dropped: number;
  totalRowCount: number;
  isExternal: boolean;
  isReadOnly: boolean;
  hasFrozenColumns: boolean;
  onPick: (rowId: string | undefined) => PickOutcome;
  children: (selection: RowSelectionParts) => ReactNode;
}) {
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const shownPick = rowId !== undefined && shownIds?.includes(rowId) === true ? rowId : undefined;
  const pickedIds = rowId === undefined ? NO_ROWS : [rowId];
  const pick = (nextRowId: string | undefined): void => {
    setProblem(describePickOutcome(onPick(nextRowId)));
  };
  return children({
    wrapTable: table => (
      // React Aria remembers the last focused radio, so a new page needs a fresh tab stop.
      <RadioGroup
        key={pageKey}
        label={`Selected row of ${label}`}
        isLabelHidden
        isReadOnly={isReadOnly}
        value={shownPick}
        onChange={nextRowId => {
          if (isReadOnly) {
            return;
          }
          pick(nextRowId);
        }}
      >
        {table}
      </RadioGroup>
    ),
    header: (
      <th
        scope="col"
        className={selectCell}
        data-select=""
        data-frozen={hasFrozenColumns ? 'select' : undefined}
      >
        <span className={srOnly}>Selected</span>
      </th>
    ),
    renderRow: row => {
      const isPicked = row.rowId !== undefined && row.rowId === rowId;
      return (
        <tr
          key={row.rowIndex}
          data-picked={isPicked}
          onClick={event => {
            // A radio's own click also reaches its row.
            const isOnRadio = event.target instanceof Element && event.target.closest('label') !== null;
            if (row.rowId !== undefined && !isPicked && !isOnRadio && !isReadOnly) {
              pick(row.rowId);
            }
          }}
        >
          <td className={selectCell} data-select="" data-frozen={hasFrozenColumns ? 'select' : undefined}>
            {row.rowId !== undefined && (
              <Radio value={row.rowId} isLabelHidden>
                {row.name}
              </Radio>
            )}
          </td>
          {row.children}
        </tr>
      );
    },
    footer: (
      <SelectionStatus
        status={
          isExternal
            ? problem
            : joinSentences([describeSelection(pickedIds, keptIds), describeDropped(dropped), problem])
        }
        widest={isExternal ? undefined : describeWidestSelection(totalRowCount)}
        isEmpty={rowId === undefined}
        onClear={() => pick(undefined)}
      />
    )
  });
}

/** Checkbox rows own range picks, filter-wide matches and refused chart batches. */
export function MultipleRowSelection({
  picks,
  page,
  keptIds,
  ask,
  readMatchQuery,
  readBatchRowIds,
  totalRowCount,
  isExternal,
  isReadOnly,
  hasFrozenColumns,
  onPick,
  onMatch,
  children
}: {
  picks: TablePicks;
  page: TablePage;
  keptIds: readonly string[] | undefined;
  ask: TableAsk;
  readMatchQuery: (() => Pick<TableMatch, 'search' | 'filters'>) | undefined;
  readBatchRowIds: () => readonly string[] | undefined;
  totalRowCount: number;
  isExternal: boolean;
  isReadOnly: boolean;
  hasFrozenColumns: boolean;
  onPick: (rowIds: readonly string[]) => PickOutcome;
  onMatch: (match: TableMatch) => PickOutcome;
  children: (selection: RowSelectionParts) => ReactNode;
}) {
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const headerPick = computeHeaderPick(readKeptPickCount(picks, page, keptIds), page.rowCount);
  const pick = (rowIds: readonly string[]): void => {
    setProblem(describePickOutcome(onPick(rowIds)));
  };
  const match = (nextMatch: TableMatch): void => {
    setProblem(describePickOutcome(onMatch(nextMatch)));
  };
  const rows = useMultipleRowPick({picks, page, keptIds, isReadOnly, onPick: pick, onMatch: match});
  const changeHeaderPick = (): void => {
    const outcome = pickHeaderRows({
      picks,
      ask,
      keptIds,
      headerPick,
      readMatchQuery,
      readBatchRowIds,
      onPick,
      onMatch
    });
    setProblem(describePickOutcome(outcome));
  };
  const frozen = hasFrozenColumns ? 'select' : undefined;
  const headerLabel = headerPick === 'none' ? 'Select all rows' : 'Deselect all rows';
  return children({
    header: (
      <th scope="col" className={selectCell} data-select="" data-frozen={frozen}>
        <Checkbox
          isLabelHidden
          isSelected={headerPick === 'all'}
          isIndeterminate={headerPick === 'some'}
          isDisabled={page.rowCount === 0}
          isReadOnly={isReadOnly}
          onChange={changeHeaderPick}
        >
          {headerLabel}
        </Checkbox>
      </th>
    ),
    notePress: rows.note,
    renderRow: row => {
      const {rowId} = row;
      const isPicked = readIsRowPicked(picks, page, row.rowIndex, rowId);
      return (
        <tr key={row.rowIndex} data-picked={isPicked}>
          <td className={selectCell} data-select="" data-frozen={frozen}>
            {rowId !== undefined && (
              <Checkbox
                isLabelHidden
                isSelected={isPicked}
                isReadOnly={isReadOnly}
                onChange={() => rows.pick(rowId)}
              >
                {row.name}
              </Checkbox>
            )}
          </td>
          {row.children}
        </tr>
      );
    },
    footer: renderSelectionStatus({
      picks,
      page,
      keptIds,
      totalRowCount,
      isExternal,
      problem,
      onClear: () => pick(NO_ROWS)
    })
  });
}

/** Reserves count and Clear space so a first pick never rewraps the footer. */
function SelectionStatus({
  status,
  widest,
  isEmpty,
  onClear
}: {
  status: string | undefined;
  widest: string | undefined;
  isEmpty: boolean;
  onClear: () => void;
}) {
  return (
    <span className={pager}>
      <span className={steadyText}>
        <span role="status">{status}</span>
        {widest !== undefined && (
          <span className={steadySizer} aria-hidden="true">
            {widest}
          </span>
        )}
      </span>
      <span className={clearHolder} data-hidden={isEmpty}>
        <NativeButton size="sm" onPress={onClear}>
          Clear
        </NativeButton>
      </span>
    </span>
  );
}

/*
 * Styles.
 */

const selectCell = css({width: 'none', _pointerCoarse: {minWidth: 'touchTarget'}});
const srOnly = css({srOnly: true});
const pager = css({display: 'inline-flex', alignItems: 'center', gap: 'control.gap'});
const steadyText = css({display: 'inline-grid', '& > *': {gridArea: '1 / 1'}});
const steadySizer = css({visibility: 'hidden'});
const clearHolder = css({'&[data-hidden="true"]': {visibility: 'hidden'}});

/*
 * Hooks.
 */

/** A press's Shift reach is consumed once, and only Space and Enter begin keyboard presses. */
export function usePressReach(): {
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

/** Range anchors survive page changes while each press supplies its own Shift reach. */
function useMultipleRowPick({
  picks,
  page,
  keptIds,
  isReadOnly,
  onPick: pick,
  onMatch: match
}: Pick<Parameters<typeof MultipleRowSelection>[0], 'picks' | 'page' | 'keptIds' | 'isReadOnly'> & {
  onPick: (rowIds: readonly string[]) => void;
  onMatch: (match: TableMatch) => void;
}) {
  const reach = usePressReach();
  const anchorRef = useRef<string | undefined>(undefined);
  const pageIds = page.pageRowIds ?? NO_ROWS;
  const pickRow = (rowId: string): void => {
    if (isReadOnly) {
      return;
    }
    const anchor = anchorRef.current;
    anchorRef.current = rowId;
    const pressReach = reach.take();
    if (picks.match !== undefined) {
      match(computeMatchPick(picks.match, picks, page, pageIds, keptIds, anchor, rowId, pressReach));
      return;
    }
    if (pressReach === 'add') {
      pick(selectRange(picks.rowIds, keptIds ?? pageIds, anchor, rowId));
      return;
    }
    pick(toggleRow(picks.rowIds, rowId));
  };
  return {note: reach.note, pick: pickRow};
}

/*
 * Helpers.
 */

export function readIsRowPicked(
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
 * Picks retained rows without expanding a filter match.
 * @sideEffect Calls `onPick` or `onMatch`.
 */
function pickHeaderRows({
  picks,
  ask,
  keptIds,
  headerPick,
  readMatchQuery,
  readBatchRowIds,
  onPick,
  onMatch
}: Pick<
  Parameters<typeof MultipleRowSelection>[0],
  'picks' | 'ask' | 'keptIds' | 'readMatchQuery' | 'readBatchRowIds' | 'onPick' | 'onMatch'
> & {headerPick: 'none' | 'some' | 'all'}): PickOutcome {
  if (headerPick !== 'none') {
    const released = releaseKeptPicks(picks, ask, keptIds);
    if (released.kind === 'match') {
      return onMatch(released.match);
    }
    return onPick(released.rowIds);
  }
  if (readMatchQuery !== undefined) {
    return onMatch({...readMatchQuery(), exceptRowIds: []});
  }
  const rowIds = readBatchRowIds();
  if (rowIds === undefined) {
    return 'refused';
  }
  return onPick(rowIds);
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

function describePickOutcome(outcome: PickOutcome): string | undefined {
  return outcome === 'refused' ? PICKS_REFUSED : undefined;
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

function renderSelectionStatus({
  picks,
  page,
  keptIds,
  totalRowCount,
  isExternal,
  problem,
  onClear
}: Pick<
  Parameters<typeof MultipleRowSelection>[0],
  'picks' | 'page' | 'keptIds' | 'totalRowCount' | 'isExternal'
> & {problem: string | undefined; onClear: () => void}) {
  const selection =
    picks.match === undefined
      ? describeSelection(picks.rowIds, keptIds)
      : describeMatchedSelection(page.pickedCount);
  const status = isExternal ? problem : joinSentences([selection, describeDropped(picks.dropped), problem]);
  const widest = isExternal ? undefined : describeWidestSelection(totalRowCount);
  return (
    <SelectionStatus
      status={status}
      widest={widest}
      isEmpty={picks.match === undefined && picks.rowIds.length === 0}
      onClear={onClear}
    />
  );
}
