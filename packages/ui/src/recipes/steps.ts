import {defineSlotRecipe} from '@pandacss/dev';

export const stepsRecipe = defineSlotRecipe({
  className: 'steps',
  slots: ['root', 'list', 'item', 'marker', 'hidden', 'message'],
  base: {
    root: {display: 'flex', flexDirection: 'column', gap: 'field.gap'},
    list: {
      display: 'flex',
      flexDirection: 'column',
      gap: 'field.gap',
      listStyle: 'none',
      margin: '0',
      padding: '0'
    },
    item: {
      display: 'flex',
      alignItems: 'center',
      gap: 'row.gap',
      fontSize: 'note',
      color: 'text',
      '&[data-state="not-started"]': {color: 'text.muted'}
    },
    marker: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: '0',
      width: 'icon.text',
      height: 'icon.text'
    },
    hidden: {srOnly: true},
    message: {fontSize: 'note', color: 'text', overflowWrap: 'anywhere'}
  }
});
