import {defineRecipe} from '@pandacss/dev';

export const linkRecipe = defineRecipe({
  className: 'link',
  jsx: ['Link', 'NewTabLink', 'LinkFace'],
  base: {
    color: 'accent',
    font: 'inherit',
    borderRadius: 'row',
    outline: 'none',
    // A new-tab link's spoken hint is placed out of sight. Placing it against the link keeps it inside
    // any scrolling box the link sits in, such as a wide table on a phone.
    position: 'relative',
    '& svg': {display: 'inline'},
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
    },
    placement: {
      inline: {},
      // A link on its own, with no sentence around it to tap through, is a finger's reach on a touch
      // screen. A long label still wraps inside the box.
      standalone: {
        _pointerCoarse: {
          display: 'inline-flex',
          alignItems: 'center',
          minHeight: 'touchTarget',
          minWidth: 'touchTarget'
        }
      }
    }
  },
  defaultVariants: {variant: 'text', placement: 'inline'}
});
