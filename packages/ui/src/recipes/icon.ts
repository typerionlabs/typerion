import {defineRecipe} from '@pandacss/dev';

export const iconRecipe = defineRecipe({
  className: 'icon',
  jsx: ['Icon'],
  base: {
    flex: 'none',
    color: 'inherit'
  },
  variants: {
    alignment: {
      center: {},
      cap: {
        alignSelf: 'baseline',
        verticalAlign: 'baseline',
        transform: 'translateY(calc((100% - 1cap) / 2))'
      }
    },
    size: {
      xs: {width: 'icon.xs', height: 'icon.xs'},
      md: {width: 'icon', height: 'icon'},
      xl: {width: 'icon.xl', height: 'icon.xl'},
      label: {width: 'icon.label', height: 'icon.label'},
      // On the lowercase letters' middle, where the eye reads a line's center: in a run of text by its
      // vertical alignment, and in a row laid out on baselines, where an icon has none, by centering.
      text: {
        width: 'icon.text',
        height: 'icon.text',
        verticalAlign: 'calc(0.5ex - 0.5em)',
        alignSelf: 'center'
      }
    }
  },
  defaultVariants: {size: 'md'}
});
