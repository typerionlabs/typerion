import {defineRecipe} from '@pandacss/dev';

export const linkRecipe = defineRecipe({
  className: 'link',
  jsx: ['Link'],
  base: {
    color: 'accent',
    font: 'inherit',
    borderRadius: 'row',
    outline: 'none',
    // The browser's visited purple sits outside the palette.
    _visited: {color: 'accent'},
    _focusVisible: {
      outlineWidth: 'focusRing',
      outlineStyle: 'solid',
      outlineColor: 'focusRing',
      outlineOffset: 'focusRing.offset'
    }
  },
  variants: {
    variant: {
      text: {textDecoration: 'none', _hover: {textDecoration: 'underline'}},
      prose: {
        textDecorationLine: 'underline',
        textUnderlineOffset: '{spacing.underlineOffset}',
        _hover: {textDecorationThickness: '{borderWidths.underline}'}
      }
    }
  },
  defaultVariants: {variant: 'text'}
});
