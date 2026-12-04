import {defineSlotRecipe} from '@pandacss/dev';

import {POPOVER_PANEL} from '#/recipes/popoverPanel.ts';

/** A popover that holds content of its own, such as a picker or a card, rather than a menu's rows. */
export const popoverRecipe = defineSlotRecipe({
  className: 'popover',
  jsx: ['Popover'],
  slots: ['popover', 'dialog'],
  base: {
    popover: {
      ...POPOVER_PANEL,
      maxWidth: 'popover',
      padding: 'popover',
      maxHeight: 'var(--available-height)',
      overflowY: 'auto',
      overscrollBehavior: 'contain'
    },
    dialog: {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-start',
      gap: 'popover',
      outline: 'none'
    }
  },
  variants: {
    fit: {
      roomy: {},
      snug: {popover: {padding: 'popover.snug'}}
    }
  },
  defaultVariants: {fit: 'roomy'}
});
