import type {Language} from '@codemirror/language';
import {classHighlighter, highlightTree} from '@lezer/highlight';

/*
 * Helpers.
 */

/** Each colored token of `source` in `language`, as its text and highlight class, in order. */
export function listTokens(language: Language, source: string): readonly (readonly [string, string])[] {
  const tokens: (readonly [string, string])[] = [];
  highlightTree(language.parser.parse(source), classHighlighter, (from, to, classes) => {
    tokens.push([source.slice(from, to), classes]);
  });
  return tokens;
}
