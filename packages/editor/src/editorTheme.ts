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

/** Hover styling only where a pointer hovers, since a tap leaves a bare `:hover` stuck on. */
const HOVER_POINTER = '(hover: hover)';

/** The editor's tooltips keep inside the window, with the page's margin either side on a phone. */
const TIP_WIDTH = `min(${token.var('sizes.languageDocs.width')}, calc(100vw - 2 * ${token.var('spacing.page')}))`;

const BORDER = `${token.var('borderWidths.control')} solid ${token.var('colors.border')}`;

/** Marks code nothing reads, such as an unused import, which the editor fades instead of underlining. */
export const UNUSED_MARK_CLASS = 'cm-typerion-unused';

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
  '.cm-scroller': {
    flexGrow: '1',
    fontFamily: token.var('fonts.code'),
    lineHeight: token.var('lineHeights.code')
  },
  '.cm-content': {
    padding: `${token.var('spacing.code')} 0 ${token.var('spacing.code.end')}`,
    caretColor: token.var('colors.accent')
  },
  '.cm-line': {
    padding: `0 ${token.var('spacing.code')}`
  },
  '.cm-placeholder': {
    color: token.var('colors.text.muted')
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
  // A symbol's docs from the language service: a colored signature, then prose.
  '.cm-typerion-docs': {
    maxWidth: TIP_WIDTH,
    maxHeight: token.var('sizes.languageDocs.height'),
    overflowY: 'auto',
    padding: `${token.var('spacing.tip.block')} ${token.var('spacing.tip.inline')}`,
    fontSize: token.var('fontSizes.log'),
    lineHeight: token.var('lineHeights.docs')
  },
  '.cm-typerion-docs pre': {
    margin: '0',
    fontFamily: token.var('fonts.code'),
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere'
  },
  '.cm-typerion-docs p': {margin: `${token.var('spacing.tip.block')} 0 0`},
  '.cm-typerion-docs code': {fontFamily: token.var('fonts.code')},
  '.cm-typerion-docs-actions': {
    display: 'flex',
    flexWrap: 'wrap',
    gap: token.var('spacing.tip.block'),
    marginTop: token.var('spacing.tip.actions')
  },
  '.cm-typerion-symbol-actions': {marginTop: token.var('spacing.tip.actions')},
  '.cm-typerion-active-parameter': {
    fontWeight: token.var('fontWeights.current'),
    textDecoration: 'underline',
    textUnderlineOffset: token.var('spacing.underlineOffset')
  },
  '.cm-typerion-overloads': {color: token.var('colors.text.muted')},
  // Each button in a tooltip: the hover's actions and each reference. A finger's size on a touch screen.
  '.cm-typerion-docs-actions button, .cm-typerion-references ul button': {
    font: 'inherit',
    minHeight: token.var('sizes.tipButton'),
    color: token.var('colors.text'),
    backgroundColor: 'transparent',
    borderRadius: token.var('radii.tipButton')
  },
  '.cm-typerion-docs-actions button': {
    padding: `${token.var('spacing.tip.button')} ${token.var('spacing.tip.inline')}`,
    border: BORDER
  },
  // The rename field: its label above the name, and a line for a refusal.
  '.cm-typerion-rename': {
    display: 'grid',
    gap: token.var('spacing.tip.gap'),
    padding: `${token.var('spacing.tip.popup')} ${token.var('spacing.tip.inline')}`,
    fontSize: token.var('fontSizes.log')
  },
  '.cm-typerion-rename label': {
    display: 'grid',
    gap: token.var('spacing.tip.gap'),
    color: token.var('colors.text.muted')
  },
  '.cm-typerion-rename input': {
    font: 'inherit',
    fontFamily: token.var('fonts.code'),
    minWidth: token.var('sizes.renameField'),
    minHeight: token.var('sizes.tipButton'),
    padding: `${token.var('spacing.tip.field.block')} ${token.var('spacing.tip.field.inline')}`,
    color: token.var('colors.text'),
    backgroundColor: token.var('colors.code.bg'),
    border: BORDER,
    borderRadius: token.var('radii.tipButton')
  },
  // The font on the scroller, since a theme's `&` can't sit inside an at-rule.
  [`@media ${COARSE_POINTER}`]: {
    '.cm-scroller': {fontSize: token.var('fontSizes.field')},
    '.cm-diagnosticAction': {minHeight: token.var('sizes.touchTarget')},
    '.cm-typerion-docs-actions button, .cm-typerion-references ul button, .cm-typerion-rename input': {
      minHeight: token.var('sizes.touchTarget')
    },
    // A field's text at 16px or more, below which Safari on a phone zooms the page into it.
    '.cm-typerion-rename input': {fontSize: token.var('fontSizes.field')},
    // Each name a box of its own, on lines as tall, so a finger never lands between two.
    '.cm-typerion-references-unlisted': {lineHeight: token.var('sizes.referenceName')},
    '.cm-typerion-references-unlisted button': {
      minWidth: token.var('sizes.referenceName'),
      minHeight: token.var('sizes.referenceName')
    }
  },
  '.cm-typerion-rename input:focus-visible': {
    outline: `${token.var('borderWidths.focusRing')} solid ${token.var('colors.focusRing')}`,
    outlineOffset: token.var('spacing.focusRing.offset')
  },
  '.cm-typerion-rename p': {
    margin: '0',
    maxWidth: token.var('sizes.renameRefusal'),
    color: token.var('colors.text.muted')
  },
  '.cm-typerion-rename p[data-tone="error"]': {color: token.var('colors.danger')},
  '.cm-typerion-rename p:empty': {display: 'none'},
  // The references list: its count, then a row per place, by cell and line over that line's code.
  '.cm-typerion-references': {
    display: 'grid',
    gap: token.var('spacing.tip.gap'),
    maxWidth: TIP_WIDTH,
    padding: `${token.var('spacing.tip.popup')} ${token.var('spacing.tip.inline')}`,
    fontSize: token.var('fontSizes.log')
  },
  '.cm-typerion-references p': {margin: '0', color: token.var('colors.text.muted')},
  '.cm-typerion-references ul': {
    display: 'grid',
    gap: token.var('spacing.tip.list'),
    maxHeight: token.var('sizes.referenceList'),
    overflowY: 'auto',
    margin: '0',
    padding: '0',
    listStyle: 'none'
  },
  '.cm-typerion-references ul button': {
    display: 'grid',
    gap: token.var('spacing.tip.entry'),
    width: token.var('sizes.fill'),
    minHeight: token.var('sizes.referenceEntry'),
    padding: `${token.var('spacing.tip.button')} ${token.var('spacing.tip.entry.inline')}`,
    textAlign: 'start',
    border: `${token.var('borderWidths.control')} solid transparent`
  },
  '.cm-typerion-references ul button:focus-visible': {
    backgroundColor: token.var('colors.code.bg'),
    borderColor: token.var('colors.focusRing'),
    outline: 'none'
  },
  [`@media ${HOVER_POINTER}`]: {
    '.cm-diagnosticAction:hover': {backgroundImage: token.var('gradients.hoverTint')},
    '.cm-typerion-docs-actions button:hover': {borderColor: token.var('colors.accent')},
    '.cm-typerion-references ul button:hover': {
      backgroundColor: token.var('colors.code.bg'),
      borderColor: token.var('colors.border')
    },
    '.cm-typerion-references-unlisted button:hover': {
      textDecorationThickness: token.var('borderWidths.underline')
    }
  },
  '.cm-typerion-references-place': {
    display: 'flex',
    alignItems: 'baseline',
    gap: token.var('spacing.tip.entry.inline'),
    color: token.var('colors.text')
  },
  '.cm-typerion-references-line': {
    fontSize: token.var('fontSizes.caption'),
    color: token.var('colors.text.muted')
  },
  '.cm-typerion-references ul code': {
    overflow: 'hidden',
    fontFamily: token.var('fonts.code'),
    color: token.var('colors.code.text'),
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis'
  },
  // The closing line's cell names: links in running text, so a native button sheds its own box, and a long
  // name wraps rather than widening the list.
  '.cm-typerion-references-unlisted': {overflowWrap: 'anywhere'},
  '.cm-typerion-references-unlisted button': {
    padding: '0',
    textAlign: 'start',
    backgroundColor: 'transparent',
    border: 'none'
  },
  '.cm-typerion-references-unlisted code': {fontFamily: token.var('fonts.code')},
  // The link look's ring and hover follow React Aria's data attributes, which a native button never gets.
  // The ring sits inside the name's box, clear of the comma and word beside it, as `focusRing.inside` does,
  // which this rule's lint reads as a primitive for its `calc`.
  '.cm-typerion-references-unlisted button:focus-visible': {
    outline: `${token.var('borderWidths.focusRing')} solid ${token.var('colors.focusRing')}`,
    outlineOffset: `calc(-1 * ${token.var('spacing.focusRing.offset')})`
  },
  '.cm-typerion-references mark': {
    color: 'inherit',
    backgroundColor: token.var('colors.codeSelection'),
    borderRadius: token.var('radii.mark')
  },
  '.cm-completionInfo': {padding: '0', maxWidth: TIP_WIDTH, overflowWrap: 'anywhere'},
  // Narrow panes use the list's available width without rounding its measured scale.
  '.cm-tooltip.cm-completionInfo-left-narrow, .cm-tooltip.cm-completionInfo-right-narrow': {
    width: 'auto'
  },
  '.cm-completionDetail': {color: token.var('colors.text.muted'), fontStyle: 'normal'},
  // A live value in prose reads as code at a glance. TypeScript's own tokens inside keep their colors.
  '.cm-prose-value': {
    fontFamily: token.var('fonts.code'),
    color: token.var('colors.syntax.function'),
    backgroundColor: token.var('colors.code.bg'),
    borderRadius: token.var('radii.mark')
  },
  '.cm-prose-value-delimiter': {color: token.var('colors.syntax.keyword')},
  '.cm-prose-citation': {color: token.var('colors.accent')},
  '.cm-prose-note': {color: token.var('colors.syntax.keyword')},
  // A formula's TeX in a text cell: its dollars quiet, its commands and its marks colored as code.
  '.cm-formula-delimiter': {color: token.var('colors.syntax.comment')},
  '.cm-formula-command': {color: token.var('colors.syntax.keyword')},
  '.cm-formula-punctuation': {color: token.var('colors.syntax.punctuation')},
  // The formula under the cursor, drawn as the page draws it, or why it won't draw.
  '.cm-formula-preview': {
    maxWidth: TIP_WIDTH,
    overflowX: 'auto',
    padding: `${token.var('spacing.tip.block')} ${token.var('spacing.tip.inline')}`
  },
  '.cm-formula-preview .live-value': {color: token.var('colors.accent')},
  '.cm-formula-problem': {color: token.var('colors.danger'), fontSize: token.var('fontSizes.log')},
  '.cm-diagnostic': {
    fontFamily: token.var('fonts.body'),
    fontSize: token.var('fontSizes.log'),
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    maxWidth: TIP_WIDTH
  },
  '.cm-diagnostic-error': {
    borderLeftColor: token.var('colors.danger')
  },
  '.cm-diagnostic-warning': {borderLeftColor: token.var('colors.warning')},
  '.cm-diagnosticAction': {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: token.var('sizes.control.sm'),
    maxWidth: token.var('sizes.fill'),
    margin: `${token.var('spacing.problems.gap')} ${token.var('spacing.problems.gap')} 0 0`,
    padding: `0 ${token.var('spacing.control.inline.sm')}`,
    fontFamily: token.var('fonts.body'),
    fontSize: token.var('fontSizes.control.sm'),
    fontWeight: token.var('fontWeights.control'),
    lineHeight: token.var('lineHeights.control'),
    color: token.var('colors.text'),
    backgroundColor: token.var('colors.surface'),
    border: BORDER,
    borderRadius: token.var('radii.control'),
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
    cursor: 'default'
  },
  '.cm-diagnosticAction:focus-visible': {
    outline: `${token.var('borderWidths.focusRing')} solid ${token.var('colors.focusRing')}`,
    outlineOffset: token.var('spacing.focusRing.offset')
  },
  [`.cm-lintRange-hint.${UNUSED_MARK_CLASS}`]: {
    backgroundImage: 'none',
    opacity: token.var('opacity.unused')
  },
  '.cm-lintRange-error': {
    backgroundImage: 'none',
    textDecoration: `underline wavy ${token.var('colors.danger')}`,
    textDecorationSkipInk: 'none',
    textUnderlineOffset: token.var('spacing.underlineOffset')
  }
});

/** The editor's syntax colors, which color code in the language service's tooltips too. */
export const highlightStyle = HighlightStyle.define([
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
