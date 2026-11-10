import type {ErrorCode} from '#/problems.ts';

/*
 * Types.
 */

export type CsvRecord = readonly {readonly value: string; readonly from: number; readonly to: number}[];

type CsvField = CsvRecord[number];

type CsvCursor = {
  to: number;
  quotedEnd: number | undefined;
};

export type CsvHeaderField = CsvRecord[number] & {
  readonly quotedEnd: number | undefined;
  readonly quotedValue: string | undefined;
};

export type CsvProblem = {
  readonly code: Extract<ErrorCode, 'csv-unclosed-quote' | 'csv-row-length'>;
  readonly offset: number;
  readonly message: string;
};

/*
 * Constants.
 */

const QUOTE = '"';
const ESCAPED_QUOTE = QUOTE + QUOTE;
const DELIMITER = ',';
const NEEDS_QUOTES_PATTERN = /[",\n\r]/;
const UNCLOSED_QUOTE_MESSAGE = 'A quoted value has no closing quote.';

/*
 * Helpers.
 */

/** Reads CSV without normalizing source offsets, including LF and CRLF records. */
export function parseCsv(
  text: string,
  delimiter = DELIMITER
): {
  readonly records: readonly CsvRecord[];
  readonly problem: {readonly from: number; readonly to: number; readonly message: string} | undefined;
} {
  const records: CsvRecord[] = [];
  // One mutable cursor and local buffers avoid allocating a new string at every input character.
  if (text === '') {
    return {records, problem: undefined};
  }
  const cursor: CsvCursor = {to: 0, quotedEnd: undefined};
  let fields: CsvField[] = [];
  let index = 0;
  for (;;) {
    const field = readField(text, index, delimiter, cursor, 'record');
    if (field === undefined) {
      const problem = createUnclosedQuoteProblem(index, text.length);
      return {records, problem};
    }
    fields.push(field);
    index = computeNextFieldStart(text, field.to);
    if (text[field.to] === delimiter) {
      continue;
    }
    records.push(fields);
    fields = [];
    // One final line break ends the last record, rather than starting an empty one.
    if (index >= text.length) {
      return {records, problem: undefined};
    }
  }
}

/** Checks syntax without materializing values or rows, leaving row-width validation to the caller. */
export function findCsvSyntaxProblem(
  text: string,
  delimiter = DELIMITER
): ReturnType<typeof parseCsv>['problem'] {
  if (text === '') {
    return undefined;
  }
  const cursor: CsvCursor = {to: 0, quotedEnd: undefined};
  let index = 0;
  while (index < text.length) {
    if (readFieldBounds(text, index, delimiter, cursor) === 'unclosed') {
      return createUnclosedQuoteProblem(index, text.length);
    }
    index = computeNextFieldStart(text, cursor.to);
  }
  return undefined;
}

/** Reads only the first record, retaining its CSV quote boundaries. */
export function readCsvHeader(
  text: string,
  delimiter = DELIMITER
): {
  readonly fields: readonly CsvHeaderField[];
  readonly end: number;
  readonly problem: ReturnType<typeof parseCsv>['problem'];
} {
  const fields: CsvHeaderField[] = [];
  if (text === '') {
    return {fields, end: 0, problem: undefined};
  }
  const cursor: CsvCursor = {to: 0, quotedEnd: undefined};
  let index = 0;
  for (;;) {
    const field = readField(text, index, delimiter, cursor, 'header');
    if (field === undefined) {
      return {
        fields,
        end: text.length,
        problem: createUnclosedQuoteProblem(index, text.length)
      };
    }
    fields.push(field);
    if (text[field.to] !== delimiter) {
      return {fields, end: field.to, problem: undefined};
    }
    index = field.to + 1;
  }
}

/** A final line break ends the last row. A blank line after it is a row of one empty field. */
export function findCsvProblem(source: string): CsvProblem | undefined {
  if (source === '') {
    return undefined;
  }
  const parsed = parseCsv(source);
  if (parsed.problem !== undefined) {
    return {
      code: 'csv-unclosed-quote',
      offset: parsed.problem.from,
      message: parsed.problem.message
    };
  }
  const [header, ...body] = parsed.records;
  const headerCount = header?.length ?? 0;
  const odd = body.find(row => row.length !== headerCount);
  if (odd === undefined) {
    return undefined;
  }
  const values = odd.length === 1 ? 'value' : 'values';
  return {
    code: 'csv-row-length',
    offset: odd[0]?.from ?? 0,
    message: `This row has ${odd.length} ${values}, and the header has ${headerCount}.`
  };
}

/** Quotes a CSV field without changing its value. */
export function writeCsvField(value: string, delimiter: string): string {
  return NEEDS_QUOTES_PATTERN.test(value) || value.includes(delimiter)
    ? `${QUOTE}${value.replaceAll(QUOTE, `${QUOTE}${QUOTE}`)}${QUOTE}`
    : value;
}

function readField(
  text: string,
  from: number,
  delimiter: string,
  cursor: CsvCursor,
  mode: 'record'
): CsvField | undefined;
function readField(
  text: string,
  from: number,
  delimiter: string,
  cursor: CsvCursor,
  mode: 'header'
): CsvHeaderField | undefined;
/** @sideEffect Advances `cursor` through the shared scanner. */
function readField(
  text: string,
  from: number,
  delimiter: string,
  cursor: CsvCursor,
  mode: 'record' | 'header'
): CsvField | CsvHeaderField | undefined {
  if (readFieldBounds(text, from, delimiter, cursor) === 'unclosed') {
    return undefined;
  }
  const {to, quotedEnd} = cursor;
  let value: string;
  let quotedValue: string | undefined;
  if (quotedEnd === undefined) {
    value = text.slice(from, to);
  } else {
    quotedValue = text.slice(from + 1, quotedEnd - 1).replaceAll(ESCAPED_QUOTE, QUOTE);
    value = quotedValue + text.slice(quotedEnd, to);
  }
  if (mode === 'header') {
    return {value, from, to, quotedEnd, quotedValue};
  }
  return {value, from, to};
}

/** @sideEffect Mutates `cursor` only after reading a complete field, without constructing its value. */
function readFieldBounds(
  text: string,
  from: number,
  delimiter: string,
  cursor: CsvCursor
): 'complete' | 'unclosed' {
  const isQuoted = text[from] === QUOTE;
  const quotedEnd = isQuoted ? findQuotedEnd(text, from + 1) : undefined;
  if (isQuoted && quotedEnd === undefined) {
    return 'unclosed';
  }
  cursor.quotedEnd = quotedEnd;
  cursor.to = findFieldEnd(text, quotedEnd ?? from, delimiter);
  return 'complete';
}

function findQuotedEnd(text: string, from: number): number | undefined {
  let index = from;
  for (;;) {
    const close = text.indexOf(QUOTE, index);
    if (close === -1) {
      return undefined;
    }
    if (text[close + 1] !== QUOTE) {
      return close + 1;
    }
    index = close + 2;
  }
}

function findFieldEnd(text: string, from: number, delimiter: string): number {
  for (let index = from; index < text.length; index += 1) {
    if (text[index] === delimiter || text[index] === '\n' || text[index] === '\r') {
      return index;
    }
  }
  return text.length;
}

function computeNextFieldStart(text: string, to: number): number {
  return to + (text[to] === '\r' && text[to + 1] === '\n' ? 2 : 1);
}

function createUnclosedQuoteProblem(
  from: number,
  to: number
): NonNullable<ReturnType<typeof parseCsv>['problem']> {
  return {from, to, message: UNCLOSED_QUOTE_MESSAGE};
}
