/*
 * What a reader needs to answer a recorded table's queries from its record, apart from the rest of the
 * runtime, so a page that never queries one loads none of it.
 */

export {readRecordedTable} from '#/lib/recordedTable.ts';
export {queryTableData} from '#/lib/tableQuery.ts';
export type {TableData} from '#/schemas/tables.ts';
