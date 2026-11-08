import {readCsvHeader, writeCsvField} from '#/csv.ts';
import type {CsvHeaderField} from '#/csv.ts';
import {decodeMetadataName, decodePercentPart, encodeMetadataName} from '#/metadataNames.ts';
import {NotebookFileError} from '#/problems.ts';
import type {SourcePoint} from '#/types/source.ts';

/*
 * Types.
 */

export type DataSourceMapping = {
  readonly sourceLineStarts: readonly number[];
  readonly fileLineStarts: readonly number[];
  readonly segments: readonly {
    readonly sourceFrom: number;
    readonly sourceTo: number;
    readonly fileFrom: number;
    readonly fileTo: number;
  }[];
};

type Segment = DataSourceMapping['segments'][number];

type DecodedField = {readonly source: string; readonly quotedEnd: number | undefined};
type Cursor = {offset: number; readonly quotedEnd: number | undefined};

/*
 * Constants.
 */

const QUOTE = '"';
const DELIMITER = ',';
const EMPTY_NAME_TOKEN = '%';
const RECORD_CHARACTERS = /[,\r\n]/;
const LAST_SINGLE_BYTE_CODE_POINT = 0x7f;
const LAST_TWO_BYTE_CODE_POINT = 0x7ff;
const PERCENT_BYTE_LENGTH = 3;
const LAST_BASIC_CODE_POINT = 0xffff;
const QUOTE_CODE_POINT = 0x22;

/*
 * Helpers.
 */

/** Encodes header names while retaining the author's CSV quoting and untouched rows. */
export function encodeDataFileSource(source: string, cellName: string): string {
  const header = readCsvHeader(source);
  if (header.problem !== undefined) {
    return source;
  }
  const parts: string[] = [];
  let from = 0;
  for (const field of header.fields) {
    const encoded = encodeField(source, field, cellName);
    if (encoded !== source.slice(field.from, field.to)) {
      parts.push(source.slice(from, field.from), encoded);
      from = field.to;
    }
  }
  return parts.length === 0 ? source : parts.join('') + source.slice(from);
}

/** Decodes only file header names into ordinary CSV and records its nonidentity spans. */
export function decodeDataFileSource(
  source: string,
  firstFileLine: number
): {
  readonly source: string;
  readonly mapping: DataSourceMapping | undefined;
} {
  const header = readCsvHeader(source);
  if (header.problem !== undefined) {
    throw new NotebookFileError(
      'csv-unclosed-quote',
      firstFileLine + countLines(source, header.problem.from) - 1,
      header.problem.message
    );
  }
  const parts: string[] = [];
  const segments: Segment[] = [];
  let from = 0;
  let shift = 0;
  for (const field of header.fields) {
    const name = decodeMetadataName(field.value);
    if (name === undefined) {
      throw new NotebookFileError(
        'invalid-column-name',
        firstFileLine + countLines(source, field.from) - 1,
        'A CSV header name has malformed percent-encoded Unicode.'
      );
    }
    const decoded = decodeField(source, field, name);
    if (decoded.source === source.slice(field.from, field.to)) {
      continue;
    }
    parts.push(source.slice(from, field.from), decoded.source);
    mapField(source, field, name, decoded, field.from + shift, segments);
    shift += decoded.source.length - (field.to - field.from);
    from = field.to;
  }
  if (parts.length === 0) {
    return {source, mapping: undefined};
  }
  const decodedHeader = parts.join('') + source.slice(from, header.end);
  return {
    source: decodedHeader + source.slice(header.end),
    mapping: {
      sourceLineStarts: computeLineStarts(decodedHeader, decodedHeader.length),
      fileLineStarts: computeLineStarts(source, header.end),
      segments
    }
  };
}

/** Maps LF lines and UTF-16 columns, covering transformed units at range boundaries. */
export function mapDataSourcePoint(
  mapping: DataSourceMapping | undefined,
  point: SourcePoint,
  boundary: 'start' | 'end'
): SourcePoint {
  if (mapping === undefined) {
    return point;
  }
  if (point.line > mapping.sourceLineStarts.length) {
    return {
      line: point.line + mapping.fileLineStarts.length - mapping.sourceLineStarts.length,
      column: point.column
    };
  }
  const lineStart = mapping.sourceLineStarts[point.line - 1];
  if (lineStart === undefined) {
    throw new Error('A cell source position must use a one-based line.');
  }
  const fileOffset = mapOffset(mapping.segments, lineStart + point.column - 1, boundary);
  const lineIndex = findLineIndex(mapping.fileLineStarts, fileOffset);
  const fileLineStart = mapping.fileLineStarts[lineIndex];
  if (fileLineStart === undefined) {
    throw new Error('The CSV header mapping has no starting line.');
  }
  return {line: lineIndex + 1, column: fileOffset - fileLineStart + 1};
}

function encodeField(source: string, field: CsvHeaderField, cellName: string): string {
  if (field.quotedEnd === undefined) {
    return encodeMetadataName(field.value, cellName);
  }
  if (field.value === '') {
    return `${QUOTE}${EMPTY_NAME_TOKEN}${QUOTE}`;
  }
  const prefix = field.quotedValue ?? '';
  const suffix = source.slice(field.quotedEnd, field.to);
  return `${QUOTE}${encodePart(prefix, cellName)}${QUOTE}${encodePart(suffix, cellName)}`;
}

function encodePart(value: string, cellName: string): string {
  return value === '' ? '' : encodeMetadataName(value, cellName);
}

function decodeField(source: string, field: CsvHeaderField, name: string): DecodedField {
  if (name === '') {
    return decodeEmptyField(source, field);
  }
  if (field.quotedEnd === undefined) {
    if (!name.startsWith(QUOTE) && !RECORD_CHARACTERS.test(name)) {
      return {source: name, quotedEnd: undefined};
    }
    return quoteName(name);
  }
  return decodeQuotedName(field.quotedValue ?? '', source.slice(field.quotedEnd, field.to), name);
}

function decodeEmptyField(source: string, field: CsvHeaderField): DecodedField {
  const isLoneHeader = field.from === 0 && field.to === source.length;
  if (field.quotedEnd !== undefined || isLoneHeader) {
    return {source: `${QUOTE}${QUOTE}`, quotedEnd: 2};
  }
  return {source: '', quotedEnd: undefined};
}

function decodeQuotedName(prefixToken: string, suffixToken: string, name: string): DecodedField {
  const prefix = decodePercentPart(prefixToken);
  const suffix = decodePercentPart(suffixToken);
  if (
    prefix === undefined ||
    suffix === undefined ||
    suffix.startsWith(QUOTE) ||
    RECORD_CHARACTERS.test(suffix)
  ) {
    return quoteName(name);
  }
  const quoted = `${QUOTE}${prefix.replaceAll(QUOTE, `${QUOTE}${QUOTE}`)}${QUOTE}`;
  return {source: quoted + suffix, quotedEnd: quoted.length};
}

function quoteName(name: string): DecodedField {
  const source = writeCsvField(name, DELIMITER);
  return {source, quotedEnd: source.startsWith(QUOTE) ? source.length : undefined};
}

/** @sideEffect Appends transformed header spans and advances local cursors. */
function mapField(
  file: string,
  field: CsvHeaderField,
  name: string,
  decoded: DecodedField,
  sourceFrom: number,
  segments: Segment[]
): void {
  const sourceCursor: Cursor = {
    offset: sourceFrom,
    quotedEnd: decoded.quotedEnd === undefined ? undefined : sourceFrom + decoded.quotedEnd
  };
  const fileCursor: Cursor = {offset: field.from, quotedEnd: field.quotedEnd};
  alignOpeningQuotes(sourceCursor, fileCursor, segments);
  let encodedOffset = 0;
  let index = 0;
  while (index < name.length) {
    alignClosingQuotes(sourceCursor, fileCursor, segments);
    const point = name.codePointAt(index);
    if (point === undefined) {
      throw new Error('The decoded CSV name ended inside a Unicode scalar.');
    }
    const width = point > LAST_BASIC_CODE_POINT ? 2 : 1;
    const sourceWidth = point === QUOTE_CODE_POINT && checkInsideQuotes(sourceCursor) ? 2 : width;
    const encodedWidth = field.value[encodedOffset] === '%' ? computePercentWidth(point) : width;
    const fileFrom = fileCursor.offset;
    advanceFileCursor(file, fileCursor, encodedWidth);
    appendSegment(segments, sourceCursor.offset, sourceWidth, fileFrom, fileCursor.offset - fileFrom);
    sourceCursor.offset += sourceWidth;
    encodedOffset += encodedWidth;
    index += width;
  }
  if (name === '') {
    const fileFrom = fileCursor.offset;
    advanceFileCursor(file, fileCursor, EMPTY_NAME_TOKEN.length);
    appendSegment(segments, sourceCursor.offset, 0, fileFrom, fileCursor.offset - fileFrom);
  }
  alignClosingQuotes(sourceCursor, fileCursor, segments);
}

/** @sideEffect Advances cursors and records inserted or removed quote wrappers. */
function alignOpeningQuotes(source: Cursor, file: Cursor, segments: Segment[]): void {
  const sourceWidth = source.quotedEnd === undefined ? 0 : 1;
  const fileWidth = file.quotedEnd === undefined ? 0 : 1;
  appendSegment(segments, source.offset, sourceWidth, file.offset, fileWidth);
  source.offset += sourceWidth;
  file.offset += fileWidth;
}

/** @sideEffect Advances cursors and records inserted or removed quote wrappers. */
function alignClosingQuotes(source: Cursor, file: Cursor, segments: Segment[]): void {
  const sourceWidth = source.offset === (source.quotedEnd ?? 0) - 1 ? 1 : 0;
  const fileWidth = file.offset === (file.quotedEnd ?? 0) - 1 ? 1 : 0;
  appendSegment(segments, source.offset, sourceWidth, file.offset, fileWidth);
  source.offset += sourceWidth;
  file.offset += fileWidth;
}

function checkInsideQuotes(cursor: Cursor): boolean {
  return cursor.quotedEnd !== undefined && cursor.offset < cursor.quotedEnd - 1;
}

/** @sideEffect Advances the encoded-name cursor across CSV quote syntax. */
function advanceFileCursor(file: string, cursor: Cursor, units: number): void {
  for (let index = 0; index < units; index += 1) {
    if (cursor.offset === (cursor.quotedEnd ?? 0) - 1) {
      cursor.offset += 1;
    }
    cursor.offset += checkInsideQuotes(cursor) && file[cursor.offset] === QUOTE ? 2 : 1;
  }
}

/** The common decoder has already validated each scalar's UTF-8 representation. */
function computePercentWidth(point: number): number {
  if (point <= LAST_SINGLE_BYTE_CODE_POINT) {
    return PERCENT_BYTE_LENGTH;
  }
  if (point <= LAST_TWO_BYTE_CODE_POINT) {
    return PERCENT_BYTE_LENGTH * 2;
  }
  return point <= LAST_BASIC_CODE_POINT ? PERCENT_BYTE_LENGTH * 3 : PERCENT_BYTE_LENGTH * 4;
}

/** @sideEffect Appends only spans whose lexical widths differ. */
function appendSegment(
  segments: Segment[],
  sourceFrom: number,
  sourceWidth: number,
  fileFrom: number,
  fileWidth: number
): void {
  if (sourceWidth !== fileWidth) {
    segments.push({sourceFrom, sourceTo: sourceFrom + sourceWidth, fileFrom, fileTo: fileFrom + fileWidth});
  }
}

function mapOffset(segments: readonly Segment[], offset: number, boundary: 'start' | 'end'): number {
  const index = findSegmentIndex(segments, offset, boundary);
  const segment = segments[index];
  if (segment !== undefined && offset >= segment.sourceFrom) {
    return projectSegmentOffset(segment, offset, boundary);
  }
  const previous = segments[index - 1];
  return previous === undefined ? offset : offset + previous.fileTo - previous.sourceTo;
}

/** Equal endpoints stay with the preceding span for starts and the following span for ends. */
function findSegmentIndex(segments: readonly Segment[], offset: number, boundary: 'start' | 'end'): number {
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const segment = segments[middle];
    if (segment === undefined) {
      throw new Error('The CSV header mapping is missing a segment.');
    }
    const isBefore = boundary === 'start' ? segment.sourceTo < offset : segment.sourceTo <= offset;
    if (isBefore) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

function projectSegmentOffset(segment: Segment, offset: number, boundary: 'start' | 'end'): number {
  if (offset === segment.sourceFrom) {
    return segment.fileFrom;
  }
  if (offset === segment.sourceTo) {
    return segment.fileTo;
  }
  return boundary === 'start' ? segment.fileFrom : segment.fileTo;
}

function computeLineStarts(source: string, end: number): readonly number[] {
  const starts = [0];
  for (
    let index = source.indexOf('\n');
    index !== -1 && index < end;
    index = source.indexOf('\n', index + 1)
  ) {
    starts.push(index + 1);
  }
  return starts;
}

function countLines(source: string, end: number): number {
  let count = 1;
  for (
    let index = source.indexOf('\n');
    index !== -1 && index < end;
    index = source.indexOf('\n', index + 1)
  ) {
    count += 1;
  }
  return count;
}

function findLineIndex(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >>> 1;
    if ((starts[middle] ?? 0) <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}
