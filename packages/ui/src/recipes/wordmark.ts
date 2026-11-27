import {defineSlotRecipe} from '@pandacss/dev';

export const wordmarkRecipe = defineSlotRecipe({
  className: 'wordmark',
  slots: ['root', 'text'],
  base: {
    root: {
      display: 'inline-flex',
      verticalAlign: 'top',
      minHeight: 'lh100',
      lineHeight: 'body',
      alignItems: 'center',
      flex: 'none',
      gap: '1.6',
      fontFamily: 'heading',
      fontWeight: 'heading',
      fontSize: 'pageBrand',
      letterSpacing: 'pageBrand',
      textTransform: 'uppercase',
      whiteSpace: 'nowrap',
      color: 'text'
    },
    text: {
      width: 'pageWordmark',
      flex: 'none',
      '@supports (text-box: trim-both cap alphabetic)': {textBox: 'trim-both cap alphabetic'}
    }
  },
  variants: {
    size: {
      compact: {},
      title: {root: {fontSize: '1.5', narrowDown: {fontSize: '1.2'}, gap: '2'}},
      notice: {root: {fontSize: '1', gap: '2'}}
    }
  },
  defaultVariants: {size: 'compact'}
});
