/*
 * Constants.
 */

/**
 * The inline-code recipe's class, with the design system's prefix. A page sets it by name, so its first
 * load carries no recipe code, and the recipe ships its rule whether or not extraction sees a use.
 */
export const INLINE_CODE_CLASS = 'ty-inline-code';

/**
 * Code set in a line of text, such as a name an author types: a chip on the inline-code well in the
 * line's own size. Contrast modes bound it, since a fill alone can't set it apart there.
 */
export const INLINE_CODE_STYLE = {
  fontFamily: 'code',
  color: 'code.text',
  background: 'code.bg.inline',
  paddingInline: 'inlineCode',
  borderRadius: 'row',
  _moreContrast: {borderWidth: 'control', borderStyle: 'solid', borderColor: 'border'},
  _highContrast: {borderWidth: 'control', borderStyle: 'solid', borderColor: 'border'}
} as const;
