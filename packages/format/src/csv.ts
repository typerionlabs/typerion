import type {ErrorCode} from '#/problems.ts';

/*
 * Types.
 */

export type CsvProblem = {
  readonly code: Extract<ErrorCode, 'csv-unclosed-quote' | 'csv-row-length'>;
  readonly offset: number;
  readonly message: string;
};

type RowShape = {readonly offset: number; readonly fieldCount: number};

/*
 * Constants.
 */

const QUOTE = '"';
const DELIMITER = ',';
const LINE_BREAK = '\n';

/*
 * Helpers.
 */

/** A final line break ends the last row. A blank line after it is a row of one empty field. */
export function findCsvProblem(source: string): CsvProblem | undefined {
  if (source === '') {
    return undefined;
  }
  const shapes = readRowShapes(source);
  if ('problem' in shapes) {
    return shapes.problem;
  }
  const [header, ...body] = shapes.rows;
  const headerCount = header?.fieldCount ?? 0;
  const odd = body.find(row => row.fieldCount !== headerCount);
  if (odd === undefined) {
    return undefined;
  }
  const values = odd.fieldCount === 1 ? 'value' : 'values';
  return {
    code: 'csv-row-length',
    offset: odd.offset,
    message: `This row has ${odd.fieldCount} ${values}, and the header has ${headerCount}.`
  };
}

/** `let` holds the scan cursor, which every field moves. */
function readRowShapes(
  source: string
): {readonly rows: readonly RowShape[]} | {readonly problem: CsvProblem} {
  const rows: RowShape[] = [];
  let index = 0;
  let rowOffset = 0;
  let fieldCount = 0;
  for (;;) {
    const fieldOffset = index;
    if (source[index] === QUOTE) {
      const afterQuote = findQuotedEnd(source, index + 1);
      if (afterQuote === undefined) {
        const message = 'A quoted value has no closing quote.';
        return {problem: {code: 'csv-unclosed-quote', offset: fieldOffset, message}};
      }
      index = afterQuote;
    }
    index = findFieldEnd(source, index);
    fieldCount += 1;
    if (source[index] === DELIMITER) {
      index += 1;
      continue;
    }
    rows.push({offset: rowOffset, fieldCount});
    // One final line break ends the last row, rather than starting an empty one.
    if (index >= source.length - 1) {
      return {rows};
    }
    index += 1;
    rowOffset = index;
    fieldCount = 0;
  }
}

/** The offset just past a quoted field's closing quote, where `""` stands for one quote. */
function findQuotedEnd(source: string, from: number): number | undefined {
  let index = from;
  for (;;) {
    const close = source.indexOf(QUOTE, index);
    if (close === -1) {
      return undefined;
    }
    if (source[close + 1] !== QUOTE) {
      return close + 1;
    }
    index = close + 2;
  }
}

function findFieldEnd(source: string, from: number): number {
  for (let index = from; index < source.length; index += 1) {
    if (source[index] === DELIMITER || source[index] === LINE_BREAK) {
      return index;
    }
  }
  return source.length;
}
