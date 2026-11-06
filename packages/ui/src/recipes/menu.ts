import {defineSlotRecipe} from '@pandacss/dev';

/** Rows are inset from the popover's edges, so a row's tint is a shape of its own rather than a band. */
export const menuRecipe = defineSlotRecipe({
  className: 'menu',
  jsx: ['Menu', 'MenuItem', 'MenuSection', 'MenuSeparator'],
  slots: ['popover', 'list', 'item', 'iconRoom', 'trailing', 'heading', 'separator', 'check'],
  base: {
    popover: {
      display: 'flex',
      flexDirection: 'column',
      minWidth: 'menu',
      padding: 'menu',
      backgroundColor: 'surface',
      borderWidth: 'control',
      borderStyle: 'solid',
      borderColor: 'border',
      borderRadius: 'popover',
      boxShadow: 'popover',
      outline: 'none'
    },
    list: {
      display: 'flex',
      flexDirection: 'column',
      outline: 'none'
    },
    item: {
      display: 'flex',
      alignItems: 'center',
      gap: 'row.gap',
      paddingBlock: 'row.block',
      paddingInline: 'row.inline',
      fontFamily: 'body',
      fontSize: 'row',
      textAlign: 'start',
      color: 'text',
      borderRadius: 'row',
      cursor: 'default',
      outline: 'none',
      _hover: {bgGradient: 'hoverTint'},
      _focusVisible: {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.offset'
      },
      _disabled: {opacity: 'disabled', bgImage: 'none', _highContrast: {color: 'text.disabled'}},
      _pointerCoarse: {minHeight: 'touchTarget'}
    },
    heading: {
      margin: '0',
      paddingInline: 'row.inline',
      paddingTop: 'row.headingTop',
      paddingBottom: 'row.headingBottom',
      fontFamily: 'body',
      fontSize: 'row.heading',
      fontWeight: 'label',
      color: 'text.muted'
    },
    separator: {
      height: '0',
      marginBlock: 'separator.block',
      marginInline: 'separator.inline',
      borderStyle: 'none',
      borderTopWidth: 'control',
      borderTopStyle: 'solid',
      borderTopColor: 'border'
    },
    check: {
      marginInlineStart: 'auto',
      color: 'accent'
    },
    // Keeps every row's words in one column beside rows that lead with an icon.
    iconRoom: {
      flex: 'none',
      width: 'icon'
    },
    // The room past the longest label is padding on this box, so the icon keeps its size.
    trailing: {
      display: 'flex',
      flex: 'none',
      marginInlineStart: 'auto',
      paddingInlineStart: 'menu.trailing',
      '& svg': {width: 'icon.label', height: 'icon.label'}
    }
  },
  variants: {
    // A `danger` row does what can't be undone, or asks first.
    tone: {
      default: {},
      danger: {item: {color: 'danger'}}
    }
  },
  defaultVariants: {tone: 'default'}
});
