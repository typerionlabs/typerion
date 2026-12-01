import {defineSlotRecipe} from '@pandacss/dev';

import {POPOVER_PANEL} from '#/recipes/popoverPanel.ts';

/** Rows are inset from the popover's edges, so a row's tint is a shape of its own rather than a band. */
export const menuRecipe = defineSlotRecipe({
  className: 'menu',
  jsx: ['Menu', 'MenuItem', 'MenuSection', 'MenuSeparator'],
  slots: [
    'popover',
    'list',
    'item',
    'label',
    'icon',
    'iconRoom',
    'trailing',
    'heading',
    'separator',
    'check'
  ],
  base: {
    popover: {
      ...POPOVER_PANEL,
      minWidth: 'menu',
      // A popover's own cap, the screen less a gutter each side, so no label widens a menu off a phone.
      maxWidth: 'popover',
      padding: 'menu'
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
      '--menu-trailing-ink': 'token(colors.text.muted)',
      _hover: {bgGradient: 'hoverTint', '--menu-trailing-ink': 'currentColor'},
      _focus: {'--menu-trailing-ink': 'currentColor'},
      // Containment can make native `:focus-visible` true during a pointer dismissal.
      '&[data-focus-visible]': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.offset'
      },
      _disabled: {opacity: 'disabled', bgImage: 'none', _highContrast: {color: 'text.disabled'}},
      _pointerCoarse: {minHeight: 'touchTarget'}
    },
    // A long word breaks anywhere, so the menu's cap can hold.
    label: {
      minWidth: '0',
      overflowWrap: 'anywhere'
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
      color: 'var(--menu-trailing-ink)',
      _highContrast: {color: 'inherit'},
      _moreContrast: {color: 'inherit'}
    }
  },
  variants: {
    // A label that is data, such as a username, may end in an ellipsis. An action's label wraps, so
    // it reads in full.
    labelOverflow: {
      wraps: {},
      truncates: {label: {overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis'}}
    },
    // A `danger` row does what can't be undone, or asks first.
    tone: {
      default: {},
      danger: {item: {color: 'danger'}}
    }
  },
  defaultVariants: {labelOverflow: 'wraps', tone: 'default'}
});
