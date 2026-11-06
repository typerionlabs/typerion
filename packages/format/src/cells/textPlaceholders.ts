/*
 * Types.
 */

export type TextPlaceholder = {
  readonly expression: string;
  readonly from: number;
  readonly to: number;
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

/*
 * Constants.
 */

const PLACEHOLDER_OPEN = '${';

const ESCAPED_PLACEHOLDER_OPEN = '\\${';

const INLINE_MATH = '$';

const DISPLAY_MATH = '$$';

const BACKTICK = '`';

const NONE = -1;

const UNKNOWN = -2;

const FENCE_OPEN_PATTERN = / {0,3}(`{3,})([^\n]*)(?:\n|$)/y;

const DIAGRAM_LANGUAGES: ReadonlySet<string> = new Set(['mermaid', 'dot']);

const NOTE_REFERENCE_PATTERN = /\[\^([^\]\s^]+)\]/y;

const NOTE_DEFINITION_PATTERN = /\[\^([^\]\s^]+)\]:[ \t]*/y;

const CITATION_KEY_CHARACTER = /[\w:.#$%&+?<>~/-]/;

const WORD_CHARACTER = /\w/;

const SPACE_CHARACTER = /\s/;

const DIGIT_CHARACTER = /\d/;

const SOURCE_ENDS: ReadonlySet<string> = new Set([';', ']']);

/** Every live value in a text cell, in order, including those in formulas and diagrams. */
export function listTextPlaceholders(markdown: string): readonly TextPlaceholder[] {
  const tables = computeScanTables(markdown);
  const placeholders: Placeholders = [];
  let index = 0;
  while (index < markdown.length) {
    const isLineStart = index === 0 || markdown[index - 1] === '\n';
    const blockEnd = isLineStart ? readBlock(markdown, index, tables, placeholders) : undefined;
    index = blockEnd ?? readInline(markdown, index, tables, placeholders) ?? index + 1;
  }
  return placeholders;
}

/*
 * Helpers.
 */

/**
 * @sideEffect Appends a diagram's live values to `placeholders`.
 */
function readBlock(
  source: string,
  lineStart: number,
  tables: ScanTables,
  placeholders: Placeholders
): number | undefined {
  return readFence(source, lineStart, tables, placeholders) ?? findNoteDefinitionEnd(source, lineStart);
}

/**
 * Where the token at `index` ends, or `undefined` for plain text.
 * @sideEffect Appends the token's live values to `placeholders`.
 */
function readInline(
  source: string,
  index: number,
  tables: ScanTables,
  placeholders: Placeholders
): number | undefined {
  if (source[index] === BACKTICK) {
    return findCodeSpanEnd(index, tables);
  }
  if (source[index - 1] === '\\') {
    return source.startsWith(ESCAPED_PLACEHOLDER_OPEN, index - 1) ? index + 2 : undefined;
  }
  if (source.startsWith('[^', index)) {
    return findNoteReferenceEnd(source, index);
  }
  if (source.startsWith('[@', index)) {
    return findCitationEnd(source, index, tables);
  }
  if (source.startsWith(PLACEHOLDER_OPEN, index)) {
    return readPlaceholderToken(source, index, tables, placeholders);
  }
  return source[index] === INLINE_MATH ? readMath(source, index, tables, placeholders) : undefined;
}

/**
 * @sideEffect Appends the live value to `placeholders`.
 */
function readPlaceholderToken(
  source: string,
  open: number,
  tables: ScanTables,
  placeholders: Placeholders
): number {
  const close = readAt(tables.closingBrace, open + 1);
  if (close === NONE) {
    return open + PLACEHOLDER_OPEN.length;
  }
  placeholders.push(readPlaceholder(source, open, close));
  return close + 1;
}

function readPlaceholder(source: string, open: number, close: number): TextPlaceholder {
  return {expression: source.slice(open + PLACEHOLDER_OPEN.length, close), from: open, to: close + 1};
}

/**
 * Only a diagram's body holds live values, other fenced code holds none.
 * @sideEffect Appends a diagram's live values to `placeholders`.
 */
function readFence(
  source: string,
  lineStart: number,
  tables: ScanTables,
  placeholders: Placeholders
): number | undefined {
  FENCE_OPEN_PATTERN.lastIndex = lineStart;
  const open = FENCE_OPEN_PATTERN.exec(source);
  if (open === null) {
    return undefined;
  }
  const markerLength = open[1]?.length ?? 0;
  const bodyFrom = lineStart + open[0].length;
  const end = findFenceEnd(source, bodyFrom, markerLength);
  const infoWord = (open[2] ?? '').trim().split(/\s/)[0] ?? '';
  if (DIAGRAM_LANGUAGES.has(infoWord)) {
    const bodyTo = findFenceBodyEnd(source, bodyFrom, end, markerLength);
    readDiagramBody(source, bodyFrom, bodyTo, tables, placeholders);
  }
  return end;
}

/**
 * @sideEffect Appends the live values to `placeholders`.
 */
function readDiagramBody(
  source: string,
  bodyFrom: number,
  bodyTo: number,
  tables: ScanTables,
  placeholders: Placeholders
): void {
  let index = bodyFrom;
  while (index < bodyTo) {
    const isOpen = source.startsWith(PLACEHOLDER_OPEN, index) && source[index - 1] !== '\\';
    const close = isOpen ? readAt(tables.closingBrace, index + 1) : NONE;
    if (close === NONE || close >= bodyTo) {
      index += 1;
      continue;
    }
    placeholders.push(readPlaceholder(source, index, close));
    index = close + 1;
  }
}

function findFenceEnd(source: string, bodyFrom: number, markerLength: number): number {
  const closePattern = new RegExp(` {0,3}\`{${markerLength},}[ \\t]*(?:\\n|$)`, 'y');
  let lineStart = bodyFrom;
  while (lineStart < source.length) {
    closePattern.lastIndex = lineStart;
    const close = closePattern.exec(source);
    if (close !== null) {
      return lineStart + close[0].length;
    }
    const lineBreak = source.indexOf('\n', lineStart);
    lineStart = lineBreak === -1 ? source.length : lineBreak + 1;
  }
  return source.length;
}

function findFenceBodyEnd(source: string, bodyFrom: number, end: number, markerLength: number): number {
  const lastLineEnd = source[end - 1] === '\n' ? end - 1 : end;
  const lastLineStart = Math.max(source.lastIndexOf('\n', lastLineEnd - 1) + 1, bodyFrom);
  const closePattern = new RegExp(`^ {0,3}\`{${markerLength},}[ \\t]*$`);
  return closePattern.test(source.slice(lastLineStart, lastLineEnd)) ? lastLineStart : end;
}

function findCodeSpanEnd(start: number, tables: ScanTables): number | undefined {
  const runLength = readAt(tables.backtickRunEnd, start) - start;
  const runs = tables.backtickRunsByLength.get(runLength) ?? [];
  const close = runs[findFirstAtLeast(runs, start + runLength)];
  return close === undefined ? undefined : close + runLength;
}

function findNoteDefinitionEnd(source: string, lineStart: number): number | undefined {
  NOTE_DEFINITION_PATTERN.lastIndex = lineStart;
  if (NOTE_DEFINITION_PATTERN.exec(source) === null) {
    return undefined;
  }
  let lineEnd = source.indexOf('\n', NOTE_DEFINITION_PATTERN.lastIndex);
  while (lineEnd !== -1) {
    const nextStart = lineEnd + 1;
    const nextEnd = source.indexOf('\n', nextStart);
    const nextLine = source.slice(nextStart, nextEnd === -1 ? source.length : nextEnd);
    NOTE_DEFINITION_PATTERN.lastIndex = nextStart;
    if (nextLine.trim() === '' || NOTE_DEFINITION_PATTERN.test(source)) {
      return nextStart;
    }
    lineEnd = nextEnd;
  }
  return source.length;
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
 * @sideEffect Appends the formula's live values to `placeholders`.
 */
function readMath(
  source: string,
  start: number,
  tables: ScanTables,
  placeholders: Placeholders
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
  let index = texStart;
  while (index < close) {
    const next = stepMath(source, index, tables);
    if (checkStepsOverPlaceholder(source, index, next)) {
      placeholders.push(readPlaceholder(source, index, next - 1));
    }
    index = next;
  }
  return close + delimiter.length;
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
  for (const blank of source.matchAll(/\n(?=[ \t]*\n)/g)) {
    blankLineAt[blank.index] = 1;
  }
  return blankLineAt;
}

function computeNextOffsets(source: string, isWanted: (character: string) => boolean): Int32Array {
  const next = new Int32Array(source.length + 1).fill(source.length);
  for (let index = source.length - 1; index >= 0; index -= 1) {
    next[index] = isWanted(source[index] ?? '') ? index : readAt(next, index + 1);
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
