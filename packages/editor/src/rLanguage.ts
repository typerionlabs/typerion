import {StreamLanguage} from '@codemirror/language';
import type {StringStream} from '@codemirror/language';
import {r} from '@codemirror/legacy-modes/mode/r';
import {tags} from '@lezer/highlight';

/*
 * Constants.
 */

// Leave single quotes unpaired so typing a roxygen comment, `#'`, adds no closing quote.
const CLOSED_BRACKETS = ['(', '[', '{', '"'];
const NAMESPACE_AFTER_PATTERN = /^:::?/;
const DEFINITION_AFTER_PATTERN = /^\s*(?:<<?-|=(?!=))\s*function\b/;
const CALL_AFTER_PATTERN = /^\s*\(/;

const TOKEN_TABLE = {
  rNamespace: tags.namespace,
  rFunctionDefinition: tags.definition(tags.function(tags.variableName)),
  rFunctionCall: tags.function(tags.variableName)
};

/** R's stream tokenizer, with same-line name lookahead for highlighting, not R syntax parsing. */
export const rLanguage = StreamLanguage.define({
  ...r,
  token: readToken,
  tokenTable: TOKEN_TABLE,
  languageData: {...r.languageData, closeBrackets: {brackets: CLOSED_BRACKETS}}
});

/*
 * Helpers.
 */

function readToken(stream: StringStream, state: unknown): string | null {
  const style = r.token(stream, state);
  if (style !== 'variable' && style !== 'builtin') {
    return style;
  }
  const after = stream.string.slice(stream.pos);
  if (NAMESPACE_AFTER_PATTERN.test(after)) {
    return 'rNamespace';
  }
  if (DEFINITION_AFTER_PATTERN.test(after)) {
    return 'rFunctionDefinition';
  }
  return CALL_AFTER_PATTERN.test(after) ? 'rFunctionCall' : style;
}
