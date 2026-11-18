/*
 * Graphviz's DOT inside a text cell's ```dot fence: its keywords, edge operators, attribute names,
 * quoted and HTML labels as strings, and its three kinds of comment. CodeMirror ships no DOT language,
 * so this is a small stream tokenizer of its own.
 */

import {StreamLanguage} from '@codemirror/language';
import type {StreamParser, StringStream} from '@codemirror/language';

import {checkIsAtLiveValue, readLiveValue} from '#/lib/diagramLiveValues.ts';

/*
 * Types.
 */

type DotState = {
  /** Open across lines. */
  isInQuotes: boolean;
  /** Open across lines. */
  isInComment: boolean;
  /** How many angle brackets of an HTML label are open, across lines. */
  htmlDepth: number;
};

/*
 * Constants.
 */

/** DOT's keywords, which it reads in any case. */
const KEYWORD_PATTERN = /^(?:strict|graph|digraph|subgraph|node|edge)\b/i;

/** A name or number, as DOT's unquoted ids are. */
const ID_PATTERN = /^[A-Za-z_\u0080-￿][\w\u0080-￿]*/;
const NUMBER_PATTERN = /^-?(?:\.\d+|\d+(?:\.\d*)?)/;

/** The tokens that hold no state, each by its pattern, in the order they're tried. */
const PLAIN_TOKENS: readonly (readonly [RegExp, string])[] = [
  [/^(?:->|--)/, 'operator'],
  [KEYWORD_PATTERN, 'keyword'],
  [NUMBER_PATTERN, 'number'],
  [ID_PATTERN, 'variableName'],
  [/^=/, 'operator'],
  [/^[[\]{}]/, 'bracket']
];

const dotParser: StreamParser<DotState> = {
  name: 'dot',
  startState: () => ({isInQuotes: false, isInComment: false, htmlDepth: 0}),
  copyState: state => ({...state}),
  token: readToken,
  languageData: {commentTokens: {line: '//', block: {open: '/*', close: '*/'}}}
};

export const dotLanguage = StreamLanguage.define(dotParser);

/*
 * Helpers.
 */

/** @sideEffect Advances `stream` and updates `state`, as CodeMirror's stream parsers do. */
function readToken(stream: StringStream, state: DotState): string | null {
  if (state.isInComment) {
    return readBlockComment(stream, state);
  }
  if (readLiveValue(stream)) {
    return null;
  }
  if (state.isInQuotes) {
    return readQuoted(stream, state);
  }
  if (state.htmlDepth > 0) {
    return readHtml(stream, state);
  }
  if (stream.eatSpace()) {
    return null;
  }
  return readStatement(stream, state);
}

/** @sideEffect Advances `stream` and updates `state`. */
function readStatement(stream: StringStream, state: DotState): string {
  if (stream.match('//') === true || (stream.sol() && stream.match('#') === true)) {
    stream.skipToEnd();
    return 'comment';
  }
  if (stream.match('/*') === true) {
    state.isInComment = true;
    return readBlockComment(stream, state);
  }
  if (stream.eat('"') !== undefined) {
    state.isInQuotes = true;
    return readQuoted(stream, state);
  }
  if (stream.eat('<') !== undefined) {
    state.htmlDepth = 1;
    return readHtml(stream, state);
  }
  return readPlainToken(stream);
}

/** @sideEffect Advances `stream` past one token. */
function readPlainToken(stream: StringStream): string {
  const found = PLAIN_TOKENS.find(([pattern]) => stream.match(pattern) !== null);
  if (found === undefined) {
    stream.next();
    return 'punctuation';
  }
  // A name before `=` is an attribute's, and any other a node's or a graph's.
  if (found[1] === 'variableName' && stream.match(/^\s*=/, false) !== null) {
    return 'propertyName';
  }
  return found[1];
}

/**
 * A quoted string up to its closing quote, a live value, or the line's end.
 * @sideEffect Advances `stream` and updates `state`.
 */
function readQuoted(stream: StringStream, state: DotState): string {
  while (!stream.eol() && !checkIsAtLiveValue(stream)) {
    const char = stream.next();
    if (char === '\\') {
      stream.next();
    } else if (char === '"') {
      state.isInQuotes = false;
      return 'string';
    }
  }
  return 'string';
}

/**
 * An HTML label, `<…>`, up to the angle bracket that closes it or the line's end.
 * @sideEffect Advances `stream` and updates `state`.
 */
function readHtml(stream: StringStream, state: DotState): string {
  while (!stream.eol() && !checkIsAtLiveValue(stream)) {
    const char = stream.next();
    if (char === '<') {
      state.htmlDepth += 1;
    } else if (char === '>') {
      state.htmlDepth -= 1;
      if (state.htmlDepth === 0) {
        return 'string';
      }
    }
  }
  return 'string';
}

/** @sideEffect Advances `stream` and updates `state`. */
function readBlockComment(stream: StringStream, state: DotState): string {
  if (stream.skipTo('*/') === true) {
    stream.match('*/');
    state.isInComment = false;
  } else {
    stream.skipToEnd();
  }
  return 'comment';
}
