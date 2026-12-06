import {defineRecipe} from '@pandacss/dev';

import {INLINE_CODE_STYLE} from '#/inlineCode.ts';

export const inlineCodeRecipe = defineRecipe({
  className: 'inline-code',
  jsx: ['InlineCode'],
  // A code face's taller metrics would push a line of interface text a pixel taller, so its box stays
  // within the line's.
  base: {...INLINE_CODE_STYLE, lineHeight: 'inlineCode'},
  staticCss: ['*']
});
