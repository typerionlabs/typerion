import {defineSlotRecipe} from '@pandacss/dev';

import {FIELD_BOX, FIELD_COARSE} from '#/recipes/fieldBox.ts';

export const numberFieldRecipe = defineSlotRecipe({
  className: 'number-field',
  jsx: ['NumberField'],
  slots: ['root', 'label', 'input'],
  base: {
    root: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: 'field.gap',
      fontFamily: 'body',
      fontSize: 'control',
      color: 'text',
      narrowDown: {width: '100%', minWidth: '0'}
    },
    label: {
      '[data-disabled] > &': {color: 'text.muted', _highContrast: {color: 'text.disabled'}}
    },
    input: {
      ...FIELD_BOX,
      width: 'numberField',
      narrowDown: {flex: '1', minWidth: '0', width: '100%'},
      paddingBlock: 'numberField.block',
      paddingInline: 'numberField.inline',
      fontSize: 'inherit',
      fontVariantNumeric: 'tabular-nums',
      borderRadius: 'numberField',
      _pointerCoarse: {...FIELD_COARSE, minHeight: 'touchTarget'}
    }
  }
});
