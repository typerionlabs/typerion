/*
 * Mermaid inside a text cell's ```mermaid fence: each diagram's kind and its statements as keywords,
 * arrows as operators, labels as strings and `%%` lines as comments. CodeMirror ships no Mermaid
 * language, so this is a small stream tokenizer of its own. It covers flowcharts and sequence diagrams
 * closely, and any other kind well enough to read.
 */

import {StreamLanguage} from '@codemirror/language';
import type {StreamParser, StringStream} from '@codemirror/language';

import {checkIsAtLiveValue, readLiveValue} from '#/lib/diagramLiveValues.ts';

/*
 * Types.
 */

type MermaidState = {
  /** The bracket that closes the shape label open across tokens, such as `]` or `)`, or none. */
  labelClose: string | undefined;
  isInQuotes: boolean;
  /** From a `:` to the end of its line, where a sequence's message or a note is plain text. */
  isInText: boolean;
  /** At the start of the first statement, the diagram's kind. */
  isAtKind: boolean;
};

/*
 * Constants.
 */

/** The kinds of diagram Mermaid draws, which open its first line. */
const KIND_PATTERN =
  /^(?:flowchart|graph|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|pie|journey|gitGraph|mindmap|timeline|quadrantChart|requirementDiagram|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|zenuml|kanban|radar|treemap|(?:xychart|sankey|block|architecture|packet)(?:-beta)?)\b/;

/** A flowchart's directions, which follow its kind or a `direction`. */
const DIRECTION_PATTERN = /^(?:TB|TD|BT|RL|LR)\b/;

/** Statements of flowcharts and sequence diagrams, and words several kinds share. */
const KEYWORDS: ReadonlySet<string> = new Set([
  'subgraph',
  'end',
  'direction',
  'classDef',
  'class',
  'style',
  'linkStyle',
  'click',
  'participant',
  'actor',
  'as',
  'loop',
  'alt',
  'else',
  'opt',
  'par',
  'and',
  'critical',
  'break',
  'rect',
  'note',
  'Note',
  'over',
  'left',
  'right',
  'of',
  'activate',
  'deactivate',
  'autonumber',
  'box',
  'title',
  'create',
  'destroy',
  'section',
  'state'
]);

/**
 * An arrow: a flowchart's `-->`, `---`, `-.->`, `==>`, `<-->` or `o--o`, and a sequence's `->>`, `-->>`,
 * `-x` or `-)`, with an end of `>`, `>>`, `x`, `o` or `)`. An `o` or `x` opens one only before a line
 * of two, so a name such as `x-ray` stays a name.
 */
const ARROW_PATTERN = /^(?:<<|<|[ox](?=--|==|-\.))?(?:-{1,3}|={2,3}|-\.+-?)(?:>>|[>xo)])?/;

/** The brackets that open a node's label, run together as `((`, `[[`, `[(` or `{{`. */
const LABEL_OPEN_PATTERN = /^[[({>]+/;
const LABEL_CLOSES: Readonly<Record<string, string>> = {'[': ']', '(': ')', '{': '}', '>': ']'};

/** The tokens that hold no state, each by its pattern, in the order they're tried. */
const PLAIN_TOKENS: readonly (readonly [RegExp, string])[] = [
  [/^\|[^|\n]*\|/, 'string'],
  [ARROW_PATTERN, 'operator'],
  [DIRECTION_PATTERN, 'atom'],
  [/^\d+(?:\.\d+)?\b/, 'number']
];

const mermaidParser: StreamParser<MermaidState> = {
  name: 'mermaid',
  startState: () => ({labelClose: undefined, isInQuotes: false, isInText: false, isAtKind: true}),
  copyState: state => ({...state}),
  token: readToken,
  languageData: {commentTokens: {line: '%%'}}
};

export const mermaidLanguage = StreamLanguage.define(mermaidParser);

/*
 * Helpers.
 */

/** @sideEffect Advances `stream` and updates `state`, as CodeMirror's stream parsers do. */
function readToken(stream: StringStream, state: MermaidState): string | null {
  if (stream.sol()) {
    state.isInText = false;
    state.isInQuotes = false;
    state.labelClose = undefined;
  }
  if (readLiveValue(stream)) {
    return null;
  }
  const open = readOpenToken(stream, state);
  if (open !== undefined) {
    return open;
  }
  if (stream.eatSpace()) {
    return null;
  }
  if (stream.match('%%') === true) {
    stream.skipToEnd();
    return 'comment';
  }
  const isAtKind = state.isAtKind;
  state.isAtKind = false;
  if (isAtKind && stream.match(KIND_PATTERN) !== null) {
    return 'keyword';
  }
  return readStatement(stream, state);
}

/**
 * The rest of a quoted label, a bracketed label or a message's text, when one is open.
 * @sideEffect Advances `stream` and updates `state`.
 */
function readOpenToken(stream: StringStream, state: MermaidState): string | undefined {
  if (state.isInQuotes) {
    return readQuoted(stream, state);
  }
  if (state.labelClose !== undefined) {
    return readLabel(stream, state, state.labelClose);
  }
  if (!state.isInText) {
    return undefined;
  }
  // Up to a `$`, which may open a value. A `$` that doesn't is text too.
  if (!stream.eatWhile(/[^$]/)) {
    stream.next();
  }
  return 'string';
}

/** @sideEffect Advances `stream` and updates `state`. */
function readStatement(stream: StringStream, state: MermaidState): string | null {
  if (stream.eat('"') !== undefined) {
    state.isInQuotes = true;
    return readQuoted(stream, state);
  }
  const open = stream.match(LABEL_OPEN_PATTERN);
  if (Array.isArray(open)) {
    state.labelClose = LABEL_CLOSES[open[0].at(-1) ?? '['];
    return 'bracket';
  }
  if (stream.eat(':') !== undefined) {
    // `:::name` gives a node a class. A single `:` starts a message's or a note's text.
    if (stream.match(/^::[\w-]+/) !== null) {
      return 'className';
    }
    state.isInText = true;
    return 'punctuation';
  }
  return readPlainToken(stream);
}

/** @sideEffect Advances `stream` past one token. */
function readPlainToken(stream: StringStream): string | null {
  const found = PLAIN_TOKENS.find(([pattern]) => stream.match(pattern) !== null);
  if (found !== undefined) {
    return found[1];
  }
  // A dash joins a name's parts, as in `stateDiagram-v2`, but never starts the arrow after a name.
  const word = stream.match(/^[A-Za-z_]\w*(?:-\w+)*/);
  if (Array.isArray(word)) {
    return KEYWORDS.has(word[0]) ? 'keyword' : 'variableName';
  }
  stream.next();
  return null;
}

/**
 * A label inside a node's brackets, up to its closing bracket or the line's end.
 * @sideEffect Advances `stream` and updates `state`.
 */
function readLabel(stream: StringStream, state: MermaidState, close: string): string {
  if (stream.peek() === '"') {
    stream.next();
    state.isInQuotes = true;
    return readQuoted(stream, state);
  }
  if (stream.match(new RegExp(`^\\${close}+`)) !== null) {
    state.labelClose = undefined;
    return 'bracket';
  }
  while (!stream.eol() && stream.peek() !== close && !checkIsAtLiveValue(stream)) {
    stream.next();
  }
  return 'string';
}

/**
 * A quoted label up to its closing quote, a live value, or the line's end.
 * @sideEffect Advances `stream` and updates `state`.
 */
function readQuoted(stream: StringStream, state: MermaidState): string {
  while (!stream.eol() && !checkIsAtLiveValue(stream)) {
    if (stream.next() === '"') {
      state.isInQuotes = false;
      return 'string';
    }
  }
  return 'string';
}
