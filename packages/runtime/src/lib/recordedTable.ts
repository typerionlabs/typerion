/*
 * A whole table as a record keeps it: JSON text the runtime writes from a cell's table, and a reader
 * reads back into the same table, so a query answers from the record as the runtime would.
 */

import {computeTextSha256} from '@typerionlabs/format/hash';
import * as v from 'valibot';

import {RECORDED_TABLE_ID} from '#/schemas/displays.ts';
import {MAX_RECORDED_TABLE_LENGTH, recordedTableSchema} from '#/schemas/tables.ts';
import type {TableData, NON_FINITE_NUMBERS} from '#/schemas/tables.ts';

/*
 * Types.
 */

type RecordedNumber = number | (typeof NON_FINITE_NUMBERS)[number] | null;

/*
 * Constants.
 */

const NON_FINITE_VALUES: Readonly<Record<(typeof NON_FINITE_NUMBERS)[number], number>> = {
  Infinity: Number.POSITIVE_INFINITY,
  '-Infinity': Number.NEGATIVE_INFINITY,
  NaN: Number.NaN
};

/**
 * The whole of `data` as recorded JSON text, or `undefined` when it is longer than a record keeps. It
 * stops as soon as the text passes the cap, so a huge table costs little.
 */
export function computeRecordedTableJson(data: TableData): string | undefined {
  if (data.rowCount > MAX_RECORDED_TABLE_LENGTH) {
    return undefined;
  }
  const parts: string[] = [];
  const written = {length: 0};
  const write = (part: string): boolean => {
    parts.push(part);
    written.length += part.length;
    return written.length <= MAX_RECORDED_TABLE_LENGTH;
  };
  write(`{"rowCount":${data.rowCount},"columns":[`);
  for (const [column, {name, align}] of data.columns.entries()) {
    const separator = column === 0 ? '' : ',';
    const head = `${separator}{"name":${JSON.stringify(name)},"align":"${align}","texts":`;
    const texts = (row: number): string => JSON.stringify(data.readCell(row, column) ?? null);
    if (!write(head) || !writeList(data.rowCount, texts, write)) {
      return undefined;
    }
    const numbers = Array.from({length: data.rowCount}, (_, row) => data.readNumber(row, column));
    const hasNumbers = numbers.some(number => number !== undefined);
    const writeNumber = (row: number): string => JSON.stringify(computeRecordedNumber(numbers[row]));
    if (hasNumbers && (!write(',"numbers":') || !writeList(data.rowCount, writeNumber, write))) {
      return undefined;
    }
    write('}');
  }
  return write(']}') ? parts.join('') : undefined;
}

/**
 * The table a record's whole-table file holds, read as the runtime's own, with the identity no run
 * issues, so its pages go to the recorded display.
 * @throws When the text is too long, isn't the file `hash` names, or isn't a recorded table.
 */
export async function readRecordedTable(hash: string, json: string): Promise<TableData> {
  if (json.length > MAX_RECORDED_TABLE_LENGTH) {
    throw new Error(`Recorded table ${hash} is longer than a record keeps.`);
  }
  if ((await computeTextSha256(json)) !== hash) {
    throw new Error(`Recorded table ${hash} has a SHA-256 mismatch.`);
  }
  const parsed = v.safeParse(recordedTableSchema, parseTableJson(json, hash), {abortEarly: true});
  if (!parsed.success) {
    throw new Error(`Invalid recorded table ${hash}: ${parsed.issues[0].message}`);
  }
  const {rowCount, columns} = parsed.output;
  return {
    tableId: RECORDED_TABLE_ID,
    columns: columns.map(({name, align}) => ({name, align})),
    rowCount,
    readCell: (row, column) => columns[column]?.texts[row] ?? undefined,
    readNumber: (row, column) => readRecordedNumber(columns[column]?.numbers?.[row])
  };
}

/*
 * Helpers.
 */

/** @sideEffect Writes each item through `write`, stopping at the first past the cap. */
function writeList(
  length: number,
  item: (index: number) => string,
  write: (part: string) => boolean
): boolean {
  if (!write('[')) {
    return false;
  }
  if (length > 0 && !write(item(0))) {
    return false;
  }
  // `let` for a walk that may stop early past the cap, so a huge table's rest is never read.
  for (let index = 1; index < length; index += 1) {
    if (!write(`,${item(index)}`)) {
      return false;
    }
  }
  return write(']');
}

function computeRecordedNumber(number: number | undefined): RecordedNumber {
  if (number === undefined) {
    return null;
  }
  if (Number.isFinite(number)) {
    return number;
  }
  if (Number.isNaN(number)) {
    return 'NaN';
  }
  return number > 0 ? 'Infinity' : '-Infinity';
}

function readRecordedNumber(number: RecordedNumber | undefined): number | undefined {
  if (number === undefined || number === null) {
    return undefined;
  }
  return typeof number === 'number' ? number : NON_FINITE_VALUES[number];
}

function parseTableJson(json: string, hash: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    throw new Error(`Invalid JSON in recorded table ${hash}.`);
  }
}
