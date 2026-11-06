import {HighlightStyle, syntaxHighlighting} from '@codemirror/language';
import type {Extension} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {tags} from '@lezer/highlight';

import {token} from '#styled-system/tokens/index.js';

/*
 * Constants.
 */

/** Safari on a phone zooms into a focused field whose text is under 16px. */
const COARSE_POINTER = '(pointer: coarse)';

/**
 * Drawn from the design system's CSS variables, so the editor follows the page's light, dark and
 * contrast modes without rebuilding its extensions. Its metrics match `EditorStandIn`'s, so the swap
 * from the stand-in moves nothing.
 */
const chromeTheme = EditorView.theme({
  '&': {
    color: token.var('colors.code.text'),
    backgroundColor: token.var('colors.code.bg'),
    fontSize: token.var('fontSizes.code')
  },
  // On the scroller, since a theme's `&` can't sit inside an at-rule.
  [`@media ${COARSE_POINTER}`]: {
    '.cm-scroller': {fontSize: token.var('fontSizes.field')}
  },
  '.cm-scroller': {
    fontFamily: token.var('fonts.code'),
    lineHeight: token.var('lineHeights.code')
  },
  '.cm-content': {
    padding: `${token.var('spacing.code')} 0`,
    caretColor: token.var('colors.accent')
  },
  '.cm-line': {
    padding: `0 ${token.var('spacing.code')}`
  },
  '&.cm-focused': {
    outline: 'none'
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: token.var('colors.accent')
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: token.var('colors.codeSelection')
  },
  '.cm-gutters': {
    backgroundColor: token.var('colors.code.bg'),
    color: token.var('colors.text.muted'),
    border: 'none'
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: token.var('colors.text')
  },
  '.cm-matchingBracket': {
    backgroundColor: token.var('colors.codeSelection'),
    outline: 'none'
  },
  '.cm-tooltip': {
    backgroundColor: token.var('colors.surface'),
    color: token.var('colors.text'),
    border: `${token.var('borderWidths.control')} solid ${token.var('colors.border')}`,
    borderRadius: token.var('radii.control')
  },
  '.cm-diagnostic': {
    fontFamily: token.var('fonts.code'),
    fontSize: token.var('fontSizes.log'),
    whiteSpace: 'pre-wrap'
  },
  '.cm-diagnostic-error': {
    borderLeftColor: token.var('colors.danger')
  },
  '.cm-lintRange-error': {
    backgroundImage: 'none',
    textDecoration: `underline wavy ${token.var('colors.danger')}`,
    textDecorationSkipInk: 'none',
    textUnderlineOffset: token.var('spacing.underlineOffset')
  }
});

const highlightStyle = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.modifier, tags.controlKeyword, tags.operatorKeyword],
    color: token.var('colors.syntax.keyword')
  },
  {tag: [tags.string, tags.special(tags.string), tags.regexp], color: token.var('colors.syntax.string')},
  {tag: [tags.number, tags.bool, tags.null], color: token.var('colors.syntax.number')},
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment],
    color: token.var('colors.syntax.comment'),
    fontStyle: 'italic'
  },
  {tag: [tags.typeName, tags.className, tags.namespace], color: token.var('colors.syntax.type')},
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: token.var('colors.syntax.function')
  },
  {
    tag: [tags.punctuation, tags.bracket, tags.operator, tags.separator],
    color: token.var('colors.syntax.punctuation')
  }
]);

export const editorTheme: Extension = [chromeTheme, syntaxHighlighting(highlightStyle)];
