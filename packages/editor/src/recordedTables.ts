/*
 * A reader's queries of a recorded table, answered from the record's whole table before its cell runs
 * live, so a reader searches, sorts, filters and pages it with no runtime. The table's file and the
 * query engine load on the first such query, so a page that never queries one carries neither.
 */

import {RECORDED_TABLE_ID} from '@typerionlabs/runtime';
import type {DisplayValue} from '@typerionlabs/runtime';
import type {queryTableData, TableData} from '@typerionlabs/runtime/recorded-tables';
import type {RecordedViewSnapshot} from '@typerionlabs/runtime/recording';

import type {ReaderRuntime} from '#/types/reader.ts';

/*
 * Types.
 */

/** Reads a record's whole-table file by its hash, wherever the host keeps its records. */
export type ReadRecordedTable = (hash: string) => Promise<string | undefined>;

type LoadedTable = {
  readonly data: TableData;
  readonly queryTableData: typeof queryTableData;
};

/**
 * Queries a cell's table: from `record` while the cell still shows its recorded table and the record
 * kept it whole, and from the runtime otherwise, or when the record's table can't be had. A query for
 * picks or chart points asks the runtime too, since those live only there.
 */
export function createRecordedTableQuery(options: {
  readonly record: RecordedViewSnapshot | undefined;
  readonly readRecordedTable: ReadRecordedTable | undefined;
  readonly readDisplay: (cellName: string) => DisplayValue | undefined;
  readonly queryRuntime: ReaderRuntime['onQueryTable'];
}): ReaderRuntime['onQueryTable'] {
  const {record, readRecordedTable, readDisplay, queryRuntime} = options;
  const loads = new Map<string, Promise<LoadedTable | undefined>>();
  return async (cellName, query) => {
    const hash = readWholeHash(record, cellName);
    const isRecordedQuery =
      readRecordedTable !== undefined &&
      hash !== undefined &&
      query.withPicks === undefined &&
      query.pointProjection === undefined &&
      checkShowsRecordedTable(readDisplay(cellName));
    if (!isRecordedQuery) {
      return queryRuntime(cellName, query);
    }
    const load = loads.get(hash) ?? loadTable(hash, readRecordedTable);
    loads.set(hash, load);
    const loaded = await load;
    if (loaded === undefined) {
      return queryRuntime(cellName, query);
    }
    return loaded.queryTableData(loaded.data, query);
  };
}

/*
 * Helpers.
 */

function readWholeHash(record: RecordedViewSnapshot | undefined, cellName: string): string | undefined {
  const cell = record?.cells.get(cellName);
  if (cell?.status !== 'finished' || cell.display?.kind !== 'table') {
    return undefined;
  }
  return cell.display.whole;
}

/** A live result replaces the recorded table, whose identity no run issues. */
function checkShowsRecordedTable(display: DisplayValue | undefined): boolean {
  return display?.kind === 'table' && display.tableId === RECORDED_TABLE_ID;
}

/**
 * The recorded table `hash` names, or `undefined` when it can't be read, checked or parsed.
 * @sideEffect Reads the host's file, loads the query engine, and logs why a table can't be had.
 */
async function loadTable(
  hash: string,
  readRecordedTable: ReadRecordedTable
): Promise<LoadedTable | undefined> {
  try {
    const json = await readRecordedTable(hash);
    if (json === undefined) {
      throw new Error(`Missing recorded table ${hash}.`);
    }
    const engine = await import('@typerionlabs/runtime/recorded-tables');
    return {data: await engine.readRecordedTable(hash, json), queryTableData: engine.queryTableData};
  } catch (error) {
    console.error("A recorded table can't be read, so its queries wait for its cell to run.", error);
    return undefined;
  }
}
