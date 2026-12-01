import {defineSlotRecipe} from '@pandacss/dev';

/*
 * Recipes.
 */

/**
 * Author controls in columns of one width, as many as fit, so a control's field fills its columns and
 * never the card. A control spans more than one column where it needs the length, and never more
 * columns than the grid has, so nothing reaches past it. One column stacks every control.
 */
export const controlGridRecipe = defineSlotRecipe({
  className: 'control-grid',
  slots: ['root', 'item'],
  base: {
    root: {
      containerName: 'controlGrid',
      containerType: 'inline-size',
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, token(sizes.controlColumn)), 1fr))',
      alignItems: 'start',
      gap: 'controlGrid.gap',
      margin: '0',
      padding: '0',
      listStyle: 'none'
    },
    item: {minWidth: '0'}
  },
  variants: {
    // `row` takes a line of its own, for a control that holds a set of its own.
    span: {
      one: {},
      two: {item: {'@controlGrid/controlsTwo': {gridColumn: 'span 2'}}},
      // Two of three columns, so the control after a one-column field meets it on its line.
      three: {
        item: {
          '@controlGrid/controlsTwo': {gridColumn: 'span 2'},
          '@controlGrid/controlsFour': {gridColumn: 'span 3'}
        }
      },
      row: {item: {gridColumn: '1 / -1'}}
    }
  },
  defaultVariants: {span: 'one'},
  staticCss: ['*']
});
