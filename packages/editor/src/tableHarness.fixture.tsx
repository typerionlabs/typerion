import type {TableMatch, TablePage, TableQuery} from '@typerionlabs/runtime';
import {useState} from 'react';

import {DataTable} from '#/DataTable.tsx';
import type {PickOutcome, TableDisplay} from '#/DataTable.tsx';
import type {TablePicks} from '#/runStates.ts';

/*
 * Types.
 */

/** A runtime that answers from rows it holds, and can hold its answers back until released. */
export type FakeRuntime = {
  readonly display: (tableId: number, rowCount: number, mode?: 'one' | 'many') => TableDisplay;
  readonly onQuery: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  readonly queries: TableQuery[];
  readonly hold: () => void;
  /** Answers without the kept rows' identities, as the runtime does past its cap on them. */
  readonly dropRowIds: () => void;
  readonly release: () => void;
};

/*
 * Constants.
 */

const NO_PICKS: TablePicks = {rowIds: [], revision: 0, dropped: 0};

/** The fake runtime's columns: a name, then its mass. */
export const COLUMNS: TableDisplay['columns'] = [
  {name: 'name', align: 'start'},
  {name: 'mass', align: 'end'}
];

/** The rows a display brings with it, as the runtime's first page. */
const FIRST_ROWS = 10;

/*
 * Components.
 */

/** A table's harness, holding its picks as the editor's run state does. */
export function TableHarness({
  table,
  onQuery,
  initialPicks = NO_PICKS,
  onRuntimePick = () => 'sent',
  onRuntimeMatch = () => 'sent'
}: {
  table: TableDisplay;
  onQuery: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  initialPicks?: TablePicks;
  onRuntimePick?: () => PickOutcome;
  onRuntimeMatch?: (match: TableMatch) => PickOutcome;
}) {
  const [picks, setPicks] = useState(initialPicks);
  return (
    <DataTable
      cellName="planets"
      table={table}
      picks={picks}
      onQuery={onQuery}
      onPick={rowIds => {
        const outcome = onRuntimePick();
        if (outcome === 'sent') {
          setPicks(current => ({rowIds, revision: current.revision + 1, dropped: 0}));
        }
        return outcome;
      }}
      onMatch={match => {
        const outcome = onRuntimeMatch(match);
        if (outcome === 'sent') {
          setPicks(current => ({rowIds: [], match, revision: current.revision + 1, dropped: 0}));
        }
        return outcome;
      }}
    />
  );
}

/*
 * Helpers.
 */

/**
 * Rows `p00` on, each of mass its index, searched by name, filtered, ordered by the first column asked,
 * and paged as the runtime does.
 */
export function createFakeRuntime(): FakeRuntime {
  const state = {
    rows: computeRows(0),
    tableId: 0,
    isHeld: false,
    isPastIdCap: false,
    held: [] as (() => void)[]
  };
  const queries: TableQuery[] = [];
  const answer = (query: TableQuery): TablePage => {
    const kept = state.rows
      .filter(row => row[0]?.includes(query.search) === true)
      .filter(row =>
        query.filters.every(filter => filter.kind !== 'text' || row[0]?.includes(filter.contains))
      );
    const [sort] = query.sorting;
    const ordered = sort?.isDescending === true ? kept.toReversed() : kept;
    const pageRows = ordered.slice(query.pageIndex * query.pageSize, (query.pageIndex + 1) * query.pageSize);
    return {
      rows: pageRows,
      rowCount: kept.length,
      tableId: state.tableId,
      pageRowIds: query.withRowIds === undefined ? undefined : pageRows.map(row => row[0] ?? ''),
      rowIds:
        query.withRowIds === undefined || state.isPastIdCap ? undefined : ordered.map(row => row[0] ?? '')
    };
  };
  return {
    display: (tableId, rowCount, mode) => {
      state.rows = computeRows(rowCount);
      state.tableId = tableId;
      const firstRows = state.rows.slice(0, FIRST_ROWS);
      return {
        kind: 'table',
        columns: COLUMNS,
        rows: firstRows,
        rowCount,
        tableId,
        selection: mode === undefined ? undefined : {mode, key: 'name'},
        pageRowIds: mode === undefined ? undefined : firstRows.map(row => row[0] ?? '')
      };
    },
    onQuery: (_cellName, query) => {
      queries.push(query);
      return new Promise(resolve => {
        const reply = (): void => resolve(answer(query));
        if (state.isHeld) {
          state.held.push(reply);
        } else {
          reply();
        }
      });
    },
    queries,
    dropRowIds: () => {
      state.isPastIdCap = true;
    },
    hold: () => {
      state.isHeld = true;
    },
    release: () => {
      state.isHeld = false;
      for (const reply of state.held.splice(0)) {
        reply();
      }
    }
  };
}

/** Rows `p00` on, as the fake runtime holds them: each a name and its index as its mass. */
export function computeRows(rowCount: number): string[][] {
  return Array.from({length: rowCount}, (_, index) => [`p${String(index).padStart(2, '0')}`, String(index)]);
}
