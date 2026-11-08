import type {ErrorCode} from '#/problems.ts';

/*
 * Types.
 */

export type CsvRecord = readonly {readonly value: string; readonly from: number; readonly to: number}[];

type CsvField = CsvRecord[number];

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
  let fields: CsvField[] = [];
  let index = 0;
  for (;;) {
    const field = readField(text, index, delimiter);
    if (field === undefined) {
      const problem = {from: index, to: text.length, message: UNCLOSED_QUOTE_MESSAGE};
      return {records, problem};
    }
    fields.push(field);
    index = field.to + (text[field.to] === '\r' && text[field.to + 1] === '\n' ? 2 : 1);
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
  let index = 0;
  for (;;) {
    const field = readField(text, index, delimiter, 'header');
    if (field === undefined) {
      return {
        fields,
        end: text.length,
        problem: {from: index, to: text.length, message: UNCLOSED_QUOTE_MESSAGE}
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

function readField(text: string, from: number, delimiter: string): CsvField | undefined;
function readField(text: string, from: number, delimiter: string, mode: 'header'): CsvHeaderField | undefined;
function readField(
  text: string,
  from: number,
  delimiter: string,
  mode?: 'header'
): CsvField | CsvHeaderField | undefined {
  if (text[from] !== QUOTE) {
    return readUnquotedField(text, from, delimiter, mode);
  }
  const quoted = readQuoted(text, from + 1);
  if (quoted === 'unclosed') {
    return undefined;
  }
  const to = findFieldEnd(text, quoted.end, delimiter);
  const value = quoted.value + text.slice(quoted.end, to);
  if (mode === 'header') {
    return {value, from, to, quotedEnd: quoted.end, quotedValue: quoted.value};
  }
  return {value, from, to};
}

function readUnquotedField(
  text: string,
  from: number,
  delimiter: string,
  mode: 'header' | undefined
): CsvField | CsvHeaderField {
  const to = findFieldEnd(text, from, delimiter);
  const value = text.slice(from, to);
  if (mode === 'header') {
    return {value, from, to, quotedEnd: undefined, quotedValue: undefined};
  }
  return {value, from, to};
}

function readQuoted(text: string, from: number): {readonly value: string; readonly end: number} | 'unclosed' {
  const parts: string[] = [];
  let index = from;
  for (;;) {
    const close = text.indexOf(QUOTE, index);
    if (close === -1) {
      return 'unclosed';
    }
    parts.push(text.slice(index, close));
    if (text[close + 1] !== QUOTE) {
      return {value: parts.join(QUOTE), end: close + 1};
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
