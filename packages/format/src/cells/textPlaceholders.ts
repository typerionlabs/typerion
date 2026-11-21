import {readTextCodeBlocks} from '#/cells/textMarkdown.ts';
import type {ReadInlineEnd, TextCodeBlock} from '#/cells/textMarkdown.ts';
import {findNoteDefinitionEnd, matchNoteDefinition} from '#/cells/textNotes.ts';

/*
 * Types.
 */

export type TextPlaceholder = {
  readonly expression: string;
  readonly from: number;
  readonly to: number;
};

export type TextCitation = {
  readonly key: string;
  readonly locator: string | undefined;
  readonly from: number;
  readonly to: number;
  readonly keyFrom: number;
  readonly keyTo: number;
};

export type TextSegment =
  | {readonly text: string}
  | {readonly placeholder: TextPlaceholder}
  | {readonly citations: readonly TextCitation[]}
  | {readonly noteReference: string; readonly from: number; readonly to: number}
  | {
      readonly noteDefinition: {
        readonly id: string;
        readonly content: string;
        readonly from: number;
        readonly to: number;
        readonly idFrom: number;
        readonly idTo: number;
        readonly contentFrom: number;
      };
    }
  | {
      readonly math: {
        readonly mode: 'inline' | 'display';
        readonly parts: readonly (string | TextPlaceholder)[];
        readonly from: number;
        readonly to: number;
        readonly texFrom: number;
        readonly texTo: number;
      };
    }
  | {
      readonly diagram: {
        readonly language: 'mermaid' | 'dot';
        readonly parts: readonly (string | TextPlaceholder)[];
        readonly from: number;
        readonly to: number;
        readonly bodyFrom: number;
      };
    };

export type TextFormula = Extract<TextSegment, {readonly math: unknown}>['math'];

/**
 * A formula and where it sits. `offset` places a note's formula in the cell, since a note's text is
 * scanned on its own.
 */
export type PlacedFormula = {
  readonly formula: TextFormula;
  readonly offset: number;
  readonly isInNote: boolean;
};

type MathMode = 'inline' | 'display';

// Lookups built once so every reader runs in linear time. Offsets index the source, `-1` is none.
type ScanTables = {
  readonly closingBrace: Int32Array;
  readonly backtickRunEnd: Int32Array;
  readonly backtickRunsByLength: ReadonlyMap<number, readonly number[]>;
  readonly blankLineAt: Uint8Array;
  readonly nextNonSpace: Int32Array;
  readonly nextLocatorEnd: Int32Array;
  readonly mathEnds: Readonly<Record<MathMode, Int32Array>>;
  readonly citationTails: Map<number, number>;
};

type Placeholders = TextPlaceholder[];

type ExpressionSpan = {readonly from: number; to: number};

type TextQuery = {
  readonly spans: ExpressionSpan[];
  unfinished: ExpressionSpan | undefined;
};

type TextScanState = {
  readonly source: string;
  readonly tables: ScanTables;
  readonly placeholders: Placeholders | undefined;
  readonly segments: TextSegment[] | undefined;
  readonly query: TextQuery | undefined;
  index: number;
  literalFrom: number;
};

/*
 * Constants.
 */

/** A note draws its text without live values, so a formula there that holds one won't draw. */
export const NOTE_VALUE_PROBLEM = 'A formula in a note can’t hold a live value.';

const PLACEHOLDER_OPEN = '${';

const ESCAPED_PLACEHOLDER_OPEN = '\\${';

const INLINE_MATH = '$';

const DISPLAY_MATH = '$$';

const BACKTICK = '`';

const NONE = -1;

const UNKNOWN = -2;

const NOTE_REFERENCE_PATTERN = /\[\^([^\]\s^]+)\]/y;

const CITATION_KEY_CHARACTER = /[\w:.#$%&+?<>~/-]/;

const WORD_CHARACTER = /\w/;

const SPACE_CHARACTER = /\s/;

const DIGIT_CHARACTER = /\d/;

const SOURCE_ENDS: ReadonlySet<string> = new Set([';', ']']);

/**
 * Raw UTF-16 inner spans. A complete value's `to` points to its closing brace, otherwise it marks the
 * editing region's boundary.
 */
export function listTextExpressionSpans(
  source: string
): readonly {readonly from: number; readonly to: number}[] {
  const query: TextQuery = {spans: [], unfinished: undefined};
  scanTextCell(source, undefined, undefined, query);
  return query.spans;
}

/** Every live value outside actual Markdown code and static notes, in compiler order. */
export function listTextPlaceholders(source: string): readonly TextPlaceholder[] {
  const placeholders: Placeholders = [];
  scanTextCell(source, placeholders);
  return placeholders;
}

export function splitTextCell(source: string): readonly TextSegment[] {
  const placeholders: Placeholders = [];
  const segments: TextSegment[] = [];
  scanTextCell(source, placeholders, segments);
  return segments;
}

/** Every formula in a text cell, in its prose and then in each note after the prose before it. */
export function listTextFormulas(source: string): readonly PlacedFormula[] {
  return splitTextCell(source).flatMap((segment): readonly PlacedFormula[] => {
    if ('math' in segment) {
      return [{formula: segment.math, offset: 0, isInNote: false}];
    }
    if (!('noteDefinition' in segment)) {
      return [];
    }
    const {content, contentFrom} = segment.noteDefinition;
    return splitTextCell(content).flatMap(part =>
      'math' in part ? [{formula: part.math, offset: contentFrom, isInNote: true}] : []
    );
  });
}

/** Shares one native block pass and one optimized inline scan when both views are required. */
export function parseTextCell(source: string): {
  readonly placeholders: readonly TextPlaceholder[];
  readonly segments: readonly TextSegment[];
} {
  const placeholders: Placeholders = [];
  const segments: TextSegment[] = [];
  scanTextCell(source, placeholders, segments);
  return {placeholders, segments};
}

/** @sideEffect Captures expressions and rich segments in the supplied scan state. */
function scanTextCell(
  source: string,
  placeholders: Placeholders | undefined,
  segments?: TextSegment[],
  query?: TextQuery
): void {
  const tables = computeScanTables(source);
  const readInlineEnd: ReadInlineEnd = index => readInline(source, index, tables);
  const codeBlocks = readTextCodeBlocks(source, readInlineEnd);
  const scan: TextScanState = {source, tables, placeholders, segments, query, index: 0, literalFrom: 0};
  let blockIndex = 0;
  while (scan.index < source.length) {
    const block = codeBlocks[blockIndex];
    if (block !== undefined && block.from <= scan.index) {
      blockIndex += 1;
      closeQueryExpression(query, block.from);
      scanCodeBlock(scan, block);
      continue;
    }
    scanInlineToken(scan);
  }
  if (segments !== undefined) {
    appendLiteralSegment(segments, source, scan.literalFrom, source.length);
  }
}

/** @sideEffect Advances `scan` and captures its diagram body when present. */
function scanCodeBlock(scan: TextScanState, block: TextCodeBlock): void {
  if (block.to <= scan.index) {
    return;
  }
  if (block.diagram === undefined || block.from !== scan.index) {
    scan.index = block.to;
    return;
  }
  const placeholders = scan.placeholders;
  const firstPlaceholder = placeholders?.length ?? 0;
  const {language, bodyFrom, bodyTo} = block.diagram;
  readDiagramBody(scan.source, bodyFrom, bodyTo, scan.tables, placeholders, scan.query);
  const segments = scan.segments;
  if (segments !== undefined && placeholders !== undefined) {
    appendRichSegment(
      scan,
      segments,
      {
        diagram: {
          language,
          bodyFrom,
          from: block.from,
          to: block.to,
          parts: splitParts(scan.source, bodyFrom, bodyTo, placeholders.slice(firstPlaceholder))
        }
      },
      block.to
    );
  }
  scan.index = block.to;
}

/** @sideEffect Advances `scan` and captures its current token. */
function scanInlineToken(scan: TextScanState): void {
  const {source, tables, placeholders, query, index} = scan;
  const firstPlaceholder = placeholders?.length ?? 0;
  const isLineStart = index === 0 || source[index - 1] === '\n';
  const noteEnd = isLineStart ? findNoteDefinitionEnd(source, index) : undefined;
  if (noteEnd !== undefined) {
    closeQueryExpression(query, index);
  }
  const end = noteEnd ?? readInline(source, index, tables, placeholders, query);
  if (end === undefined) {
    scan.index += 1;
    return;
  }
  appendInlineSegment(scan, end, firstPlaceholder);
  scan.index = end;
}

/** @sideEffect Appends the captured rich token to `scan.segments` when requested. */
function appendInlineSegment(scan: TextScanState, to: number, firstPlaceholder: number): void {
  const {source, index, segments, placeholders, tables} = scan;
  if (segments === undefined || placeholders === undefined) {
    return;
  }
  const segment = readRichSegment(source, index, to, placeholders.slice(firstPlaceholder), tables);
  if (segment !== undefined) {
    appendRichSegment(scan, segments, segment, to);
  }
}

/** @sideEffect Caps the unfinished query span at an opaque Markdown boundary. */
function closeQueryExpression(query: TextQuery | undefined, to: number): void {
  if (query?.unfinished === undefined) {
    return;
  }
  query.unfinished.to = to;
  query.unfinished = undefined;
}

/** @sideEffect Ends the preceding unfinished query only when a real opaque token exists. */
function closeQueryAtToken(
  query: TextQuery | undefined,
  from: number,
  to: number | undefined
): number | undefined {
  if (to !== undefined) {
    closeQueryExpression(query, from);
  }
  return to;
}

function appendRichSegment(
  scan: TextScanState,
  segments: TextSegment[],
  segment: TextSegment,
  to: number
): void {
  appendLiteralSegment(segments, scan.source, scan.literalFrom, scan.index);
  segments.push(segment);
  scan.literalFrom = to;
}

function appendLiteralSegment(segments: TextSegment[], source: string, from: number, to: number): void {
  if (from < to) {
    segments.push({text: source.slice(from, to)});
  }
}

/*
 * Helpers.
 */

function readRichSegment(
  source: string,
  from: number,
  to: number,
  placeholders: readonly TextPlaceholder[],
  tables: ScanTables
): TextSegment | undefined {
  const definition = matchNoteDefinition(source, from);
  if (definition !== null) {
    return readNoteDefinitionSegment(source, from, to, definition);
  }
  if (source[from - 1] === '\\') {
    return undefined;
  }
  switch (source[from]) {
    case '[':
      return readBracketSegment(source, from, to, tables);
    case '$':
      return readDollarSegment(source, from, to, placeholders);
    default:
      return undefined;
  }
}

function readNoteDefinitionSegment(
  source: string,
  from: number,
  to: number,
  definition: RegExpExecArray
): TextSegment {
  return {
    noteDefinition: {
      id: definition[1] ?? '',
      content: source.slice(from + definition[0].length, to),
      from,
      to,
      idFrom: from + 2,
      idTo: from + 2 + (definition[1]?.length ?? 0),
      contentFrom: from + definition[0].length
    }
  };
}

function readBracketSegment(
  source: string,
  from: number,
  to: number,
  tables: ScanTables
): TextSegment | undefined {
  if (source.startsWith('[^', from)) {
    return {noteReference: source.slice(from + 2, to - 1), from, to};
  }
  if (source.startsWith('[@', from)) {
    return {citations: readCitations(source, from, to, tables)};
  }
  return undefined;
}

function readDollarSegment(
  source: string,
  from: number,
  to: number,
  placeholders: readonly TextPlaceholder[]
): TextSegment | undefined {
  if (source.startsWith(PLACEHOLDER_OPEN, from)) {
    const placeholder = placeholders[0];
    return placeholder === undefined ? undefined : {placeholder};
  }
  const mode = source.startsWith(DISPLAY_MATH, from) ? 'display' : 'inline';
  const width = mode === 'display' ? 2 : 1;
  return {
    math: {
      mode,
      parts: splitParts(source, from + width, to - width, placeholders),
      from,
      to,
      texFrom: from + width,
      texTo: to - width
    }
  };
}

function splitParts(
  source: string,
  from: number,
  to: number,
  placeholders: readonly TextPlaceholder[]
): readonly (string | TextPlaceholder)[] {
  const parts = placeholders.flatMap((placeholder, index) => {
    const previous = placeholders[index - 1];
    return [source.slice(previous?.to ?? from, placeholder.from), placeholder];
  });
  return [...parts, source.slice(placeholders.at(-1)?.to ?? from, to)];
}

function readCitations(
  source: string,
  from: number,
  to: number,
  tables: ScanTables
): readonly TextCitation[] {
  const citations: TextCitation[] = [];
  let at = from + 1;
  while (at < to - 1) {
    const keyFrom = at + 1;
    const keyTo = findCitationKeyEnd(source, keyFrom);
    const end = findCitedSourceEnd(source, at, tables);
    const afterKey = readAt(tables.nextNonSpace, keyTo);
    const locator = source[afterKey] === ',' ? source.slice(afterKey + 1, end).trim() : undefined;
    citations.push({
      key: source.slice(keyFrom, keyTo),
      locator,
      from: at === from + 1 ? from : at,
      to: end === to - 1 ? to : end,
      keyFrom,
      keyTo
    });
    at = readAt(tables.nextNonSpace, end + 1);
  }
  return citations;
}

/**
 * Where the token at `index` ends, or `undefined` for plain text.
 * Native note reachability uses this same precedence without collecting live values.
 * @sideEffect Appends live values and query spans when capture is requested.
 */
function readInline(
  source: string,
  index: number,
  tables: ScanTables,
  placeholders?: Placeholders,
  query?: TextQuery
): number | undefined {
  if (source[index] === BACKTICK) {
    return closeQueryAtToken(query, index, findCodeSpanEnd(index, tables));
  }
  if (source[index - 1] === '\\') {
    return source.startsWith(ESCAPED_PLACEHOLDER_OPEN, index - 1)
      ? closeQueryAtToken(query, index - 1, index + 2)
      : undefined;
  }
  if (source.startsWith('[^', index)) {
    return closeQueryAtToken(query, index, findNoteReferenceEnd(source, index));
  }
  if (source.startsWith('[@', index)) {
    return closeQueryAtToken(query, index, findCitationEnd(source, index, tables));
  }
  if (source.startsWith(PLACEHOLDER_OPEN, index)) {
    return readPlaceholderToken(source, index, tables, placeholders, query);
  }
  return source[index] === INLINE_MATH ? readMath(source, index, tables, placeholders, query) : undefined;
}

/**
 * @sideEffect Appends a complete live value or an unfinished query span.
 */
function readPlaceholderToken(
  source: string,
  open: number,
  tables: ScanTables,
  placeholders?: Placeholders,
  query?: TextQuery,
  limit: number = source.length
): number {
  const close = readAt(tables.closingBrace, open + 1);
  if (close === NONE || close >= limit) {
    if (query !== undefined && query.unfinished === undefined) {
      const span = {from: open + PLACEHOLDER_OPEN.length, to: limit};
      query.spans.push(span);
      query.unfinished = span;
    }
    return open + PLACEHOLDER_OPEN.length;
  }
  closeQueryExpression(query, open);
  placeholders?.push(readPlaceholder(source, open, close));
  query?.spans.push({from: open + PLACEHOLDER_OPEN.length, to: close});
  return close + 1;
}

function readPlaceholder(source: string, open: number, close: number): TextPlaceholder {
  return {expression: source.slice(open + PLACEHOLDER_OPEN.length, close), from: open, to: close + 1};
}

/**
 * @sideEffect Appends diagram live values and bounded query spans.
 */
function readDiagramBody(
  source: string,
  bodyFrom: number,
  bodyTo: number,
  tables: ScanTables,
  placeholders?: Placeholders,
  query?: TextQuery
): void {
  let index = bodyFrom;
  while (index < bodyTo) {
    if (source.startsWith(PLACEHOLDER_OPEN, index) && source[index - 1] !== '\\') {
      index = readPlaceholderToken(source, index, tables, placeholders, query, bodyTo);
    } else {
      index += 1;
    }
  }
  closeQueryExpression(query, bodyTo);
}

function findCodeSpanEnd(start: number, tables: ScanTables): number | undefined {
  const runLength = readAt(tables.backtickRunEnd, start) - start;
  const runs = tables.backtickRunsByLength.get(runLength) ?? [];
  const close = runs[findFirstAtLeast(runs, start + runLength)];
  return close === undefined ? undefined : close + runLength;
}

function findNoteReferenceEnd(source: string, start: number): number | undefined {
  NOTE_REFERENCE_PATTERN.lastIndex = start;
  if (NOTE_REFERENCE_PATTERN.exec(source) === null) {
    return undefined;
  }
  const end = NOTE_REFERENCE_PATTERN.lastIndex;
  return source[end] === '(' ? undefined : end;
}

/** The end of a pandoc citation such as `[@key, p. 3]`, or `undefined` for brackets that aren't one. */
function findCitationEnd(source: string, start: number, tables: ScanTables): number | undefined {
  const sourceEnd = findCitedSourceEnd(source, start + 1, tables);
  const close = source[sourceEnd] === ';' ? findCitationTail(source, sourceEnd, tables) : sourceEnd;
  if (close === NONE || source[close + 1] === '(') {
    return undefined;
  }
  return close + 1;
}

/**
 * Caches each answer, since the citations a failed one holds in its locator all reach the same sources.
 * @sideEffect Fills `tables.citationTails`.
 */
function findCitationTail(source: string, separator: number, tables: ScanTables): number {
  const pending: number[] = [];
  let current = separator;
  while (source[current] === ';' && !tables.citationTails.has(current)) {
    pending.push(current);
    current = findCitedSourceEnd(source, readAt(tables.nextNonSpace, current + 1), tables);
  }
  const close = tables.citationTails.get(current) ?? current;
  for (const position of pending) {
    tables.citationTails.set(position, close);
  }
  return close;
}

function findCitedSourceEnd(source: string, at: number, tables: ScanTables): number {
  const keyEnd = source[at] === '@' ? findCitationKeyEnd(source, at + 1) : NONE;
  if (keyEnd === NONE) {
    return NONE;
  }
  const afterKey = readAt(tables.nextNonSpace, keyEnd);
  if (SOURCE_ENDS.has(source[afterKey] ?? '')) {
    return afterKey;
  }
  if (source[afterKey] !== ',') {
    return NONE;
  }
  const locatorEnd = readAt(tables.nextLocatorEnd, readAt(tables.nextNonSpace, afterKey + 1));
  const end = source[locatorEnd] === '\n' ? readAt(tables.nextNonSpace, locatorEnd) : locatorEnd;
  return SOURCE_ENDS.has(source[end] ?? '') ? end : NONE;
}

function findCitationKeyEnd(source: string, from: number): number {
  if (!WORD_CHARACTER.test(source[from] ?? '')) {
    return NONE;
  }
  let end = from + 1;
  while (CITATION_KEY_CHARACTER.test(source[end] ?? '')) {
    end += 1;
  }
  return WORD_CHARACTER.test(source[end - 1] ?? '') ? end : NONE;
}

/**
 * The end of the formula opening at `start`, by pandoc's rules, or `undefined` when the dollar is money
 * or text.
 * @sideEffect Caches math boundaries and captures live values or query spans.
 */
function readMath(
  source: string,
  start: number,
  tables: ScanTables,
  placeholders?: Placeholders,
  query?: TextQuery
): number | undefined {
  const mode: MathMode = source.startsWith(DISPLAY_MATH, start) ? 'display' : 'inline';
  const delimiter = mode === 'display' ? DISPLAY_MATH : INLINE_MATH;
  const texStart = start + delimiter.length;
  if (!checkOpensMath(source, texStart, mode, tables)) {
    return undefined;
  }
  // The formula's first character never closes it, so the walk takes one step before it can.
  const close = findMathClose(source, stepMath(source, texStart, tables), mode, tables);
  if (close === NONE) {
    return undefined;
  }
  closeQueryExpression(query, start);
  collectMathExpressions(source, texStart, close, tables, placeholders, query);
  return close + delimiter.length;
}

/** @sideEffect Collects complete runtime values and bounded query spans inside an established formula. */
function collectMathExpressions(
  source: string,
  from: number,
  to: number,
  tables: ScanTables,
  placeholders: Placeholders | undefined,
  query: TextQuery | undefined
): void {
  if (placeholders === undefined && query === undefined) {
    return;
  }
  let index = from;
  while (index < to) {
    index = source.startsWith(PLACEHOLDER_OPEN, index)
      ? readPlaceholderToken(source, index, tables, placeholders, query, to)
      : stepMath(source, index, tables);
  }
  closeQueryExpression(query, to);
}

function checkOpensMath(source: string, texStart: number, mode: MathMode, tables: ScanTables): boolean {
  const first = source[texStart];
  if (first === undefined || tables.blankLineAt[texStart] === 1) {
    return false;
  }
  return mode === 'display' || !SPACE_CHARACTER.test(first);
}

/**
 * Caches each offset's answer, since walks from every dollar of a line would otherwise repeat.
 * @sideEffect Fills `tables.mathEnds`.
 */
function findMathClose(source: string, from: number, mode: MathMode, tables: ScanTables): number {
  const ends = tables.mathEnds[mode];
  const visited: number[] = [];
  let index = from;
  let close = NONE;
  while (index < source.length && tables.blankLineAt[index] !== 1) {
    const known = readAt(ends, index);
    if (known !== UNKNOWN) {
      close = known;
      break;
    }
    visited.push(index);
    const next = stepMath(source, index, tables);
    // A `${…}` is a live value, so a dollar closes the formula only where none opens.
    if (!checkStepsOverPlaceholder(source, index, next) && checkClosesMath(source, index, mode)) {
      close = index;
      break;
    }
    index = next;
  }
  for (const position of visited) {
    ends[position] = close;
  }
  return close;
}

function stepMath(source: string, index: number, tables: ScanTables): number {
  if (source[index] === '\\') {
    return index + 2;
  }
  const close = source.startsWith(PLACEHOLDER_OPEN, index) ? readAt(tables.closingBrace, index + 1) : NONE;
  return close === NONE ? index + 1 : close + 1;
}

function checkStepsOverPlaceholder(source: string, index: number, next: number): boolean {
  return source.startsWith(PLACEHOLDER_OPEN, index) && next > index + 1;
}

function checkClosesMath(source: string, index: number, mode: MathMode): boolean {
  if (mode === 'display') {
    return source.startsWith(DISPLAY_MATH, index);
  }
  return (
    source[index] === INLINE_MATH &&
    !SPACE_CHARACTER.test(source[index - 1] ?? ' ') &&
    !DIGIT_CHARACTER.test(source[index + 1] ?? '')
  );
}

function computeScanTables(source: string): ScanTables {
  const {runEnd, runsByLength} = computeBacktickRuns(source);
  return {
    closingBrace: computeClosingBraces(source),
    backtickRunEnd: runEnd,
    backtickRunsByLength: runsByLength,
    blankLineAt: computeBlankLines(source),
    nextNonSpace: computeNextOffsets(source, character => !SPACE_CHARACTER.test(character)),
    nextLocatorEnd: computeNextOffsets(source, character => character === '\n' || SOURCE_ENDS.has(character)),
    mathEnds: {
      inline: new Int32Array(source.length).fill(UNKNOWN),
      display: new Int32Array(source.length).fill(UNKNOWN)
    },
    citationTails: new Map()
  };
}

function computeClosingBraces(source: string): Int32Array {
  const closingBrace = new Int32Array(source.length).fill(NONE);
  const open: number[] = [];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '{') {
      open.push(index);
    } else if (source[index] === '}' && open.length > 0) {
      closingBrace[open.pop() ?? 0] = index;
    }
  }
  return closingBrace;
}

function computeBacktickRuns(source: string): {
  readonly runEnd: Int32Array;
  readonly runsByLength: ReadonlyMap<number, readonly number[]>;
} {
  const runEnd = new Int32Array(source.length).fill(NONE);
  const runsByLength = new Map<number, number[]>();
  for (const run of source.matchAll(/`+/g)) {
    const end = run.index + run[0].length;
    runEnd.fill(end, run.index, end);
    const runs = runsByLength.get(run[0].length) ?? [];
    runs.push(run.index);
    runsByLength.set(run[0].length, runs);
  }
  return {runEnd, runsByLength};
}

function computeBlankLines(source: string): Uint8Array {
  const blankLineAt = new Uint8Array(source.length);
  for (const blank of source.matchAll(/\n(?=[ \t]*\r?\n)/g)) {
    blankLineAt[blank.index] = 1;
  }
  return blankLineAt;
}

function computeNextOffsets(source: string, checkIsWanted: (character: string) => boolean): Int32Array {
  const next = new Int32Array(source.length + 1).fill(source.length);
  for (let index = source.length - 1; index >= 0; index -= 1) {
    next[index] = checkIsWanted(source[index] ?? '') ? index : readAt(next, index + 1);
  }
  return next;
}

function readAt(table: Int32Array, index: number): number {
  return table[index] ?? NONE;
}

function findFirstAtLeast(values: readonly number[], target: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((values[middle] ?? 0) < target) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}
