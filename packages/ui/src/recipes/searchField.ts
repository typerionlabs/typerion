import {defineSlotRecipe} from '@pandacss/dev';

import {FIELD_BOX, FIELD_COARSE} from '#/recipes/fieldBox.ts';

export const searchFieldRecipe = defineSlotRecipe({
  className: 'search-field',
  jsx: ['SearchField'],
  slots: ['root', 'input'],
  base: {
    root: {
      display: 'flex',
      width: 'searchField',
      maxWidth: '100%',
      narrowDown: {width: '100%'}
    },
    input: {
      ...FIELD_BOX,
      width: '100%',
      paddingBlock: 'searchField.block',
      paddingInline: 'searchField.inline',
      fontSize: 'control',
      _pointerCoarse: {...FIELD_COARSE, minHeight: 'touchTarget'}
    }
  }
});
