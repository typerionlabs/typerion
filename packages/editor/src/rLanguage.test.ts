import {closeBrackets, insertBracket} from '@codemirror/autocomplete';
import {matchBrackets} from '@codemirror/language';
import {EditorState} from '@codemirror/state';
import {highlightCode, tagHighlighter, tags} from '@lezer/highlight';
import {describe, expect, it} from 'vitest';

import {rLanguage} from '#/rLanguage.ts';

/*
 * Constants.
 */

const HIGHLIGHTER = tagHighlighter([
  {tag: tags.namespace, class: 'namespace'},
  {tag: tags.definition(tags.function(tags.variableName)), class: 'definition'},
  {tag: tags.function(tags.variableName), class: 'function'},
  {tag: tags.keyword, class: 'keyword'},
  {tag: tags.comment, class: 'comment'},
  {tag: tags.string, class: 'string'},
  {tag: tags.number, class: 'number'}
]);

/*
 * Tests.
 */

describe('rLanguage', () => {
  it('highlights calls, function definitions and package or cell namespaces', () => {
    const code = 'scale <- function(x) round(x)\nn <- glue::glue("a")\nw <- cell.week::week';

    expect(readSpans(code)).toEqual([
      ['scale', 'definition'],
      ['function', 'keyword'],
      ['round', 'function'],
      ['glue', 'namespace'],
      ['glue', 'function'],
      ['"a"', 'string'],
      ['cell.week', 'namespace']
    ]);
  });

  it.each(['<-', '<<-', '='])('recognizes a function definition assigned with %s', assignment => {
    expect(readSpans(`scale ${assignment} function(x) x`)).toEqual([
      ['scale', 'definition'],
      ['function', 'keyword']
    ]);
  });

  it('recognizes internal namespaces and calls separated from their parentheses by space', () => {
    expect(readSpans('pkg:::hidden (x)\nlist (x)')).toEqual([
      ['pkg', 'namespace'],
      ['hidden', 'function'],
      ['list', 'function']
    ]);
  });

  it('leaves ordinary and built-in names alone when they are only read', () => {
    expect(readSpans('total <- x + y\nlist\nfunction_name <- value')).toEqual([]);
  });

  it('does not confuse equality or a name beginning with function for a definition', () => {
    expect(readSpans('scale == function(x) x\nother <- function_name')).toEqual([['function', 'keyword']]);
  });

  it('limits name lookahead to the same line and requires an adjacent namespace separator', () => {
    expect(readSpans('pkg ::value\npkg\n::value\nread\n(x)\nscale <-\nfunction(x) x')).toEqual([
      ['function', 'keyword']
    ]);
  });

  it('keeps namespace and call syntax inside comments and strings inert', () => {
    const code = "# pkg::run()\n#' @export\ntext <- \"pkg::run()\"\nother <- 'round()'";

    expect(readSpans(code)).toEqual([
      ['# pkg::run()', 'comment'],
      ["#' @export", 'comment'],
      ['"pkg::run()"', 'string'],
      ["'round()'", 'string']
    ]);
  });

  it.each([
    ['(', ')'],
    ['[', ']'],
    ['{', '}'],
    ['"', '"']
  ])('closes %s with %s when typed', (opening, closing) => {
    const state = EditorState.create({extensions: [rLanguage, closeBrackets()]});
    const transaction = insertBracket(state, opening);

    expect(transaction?.newDoc.toString()).toBe(`${opening}${closing}`);
    expect(transaction?.newSelection.main.head).toBe(opening.length);
  });

  it('does not automatically pair a single quote, including after a roxygen comment marker', () => {
    const empty = EditorState.create({extensions: [rLanguage, closeBrackets()]});
    const comment = EditorState.create({
      doc: '#',
      selection: {anchor: 1},
      extensions: [rLanguage, closeBrackets()]
    });

    expect(insertBracket(empty, "'")).toBeNull();
    expect(insertBracket(comment, "'")).toBeNull();
  });

  it('matches nested brackets without treating comment or string contents as code brackets', () => {
    const code = 'fn(")", # ]\n [1])';
    const state = EditorState.create({doc: code, extensions: [rLanguage]});

    expect(matchBrackets(state, 2, 1)).toEqual({
      start: {from: 2, to: 3},
      end: {from: code.length - 1, to: code.length},
      matched: true
    });
  });

  it('reports a mismatched closing bracket', () => {
    const state = EditorState.create({doc: 'fn(]', extensions: [rLanguage]});

    expect(matchBrackets(state, 2, 1)).toEqual({
      start: {from: 2, to: 3},
      end: {from: 3, to: 4},
      matched: false
    });
  });
});

/*
 * Helpers.
 */

function readSpans(code: string): readonly (readonly [string, string])[] {
  const spans: (readonly [string, string])[] = [];
  highlightCode(
    code,
    rLanguage.parser.parse(code),
    HIGHLIGHTER,
    (text, classes) => {
      spans.push([text, classes]);
    },
    () => undefined
  );
  return spans.filter(([, classes]) => classes !== '');
}
