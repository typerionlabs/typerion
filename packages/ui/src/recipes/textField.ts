import {defineSlotRecipe} from '@pandacss/dev';

import {FIELD_BOX, FIELD_COARSE} from '#/recipes/fieldBox.ts';

export const textFieldRecipe = defineSlotRecipe({
  className: 'text-field',
  jsx: ['TextField'],
  slots: ['root', 'label', 'input', 'description', 'problem'],
  base: {
    root: {
      display: 'flex',
      flexDirection: 'column',
      gap: 'field.gap',
      minWidth: '0'
    },
    label: {
      fontFamily: 'body',
      fontSize: 'label',
      fontWeight: 'label',
      color: 'text',
      '[data-disabled] > &': {color: 'text.muted', _highContrast: {color: 'text.disabled'}}
    },
    input: {
      ...FIELD_BOX,
      width: '100%',
      height: 'field',
      paddingInline: 'field.inline',
      fontSize: 'field',
      _pointerCoarse: {...FIELD_COARSE, height: 'touchTarget'},
      _placeholder: {color: 'text.muted'},
      // A few lines, as tall as the field's `rows`, and resizable only up and down. The element in the
      // selector outranks the touch height.
      '&:is(textarea)': {
        height: 'auto',
        paddingBlock: 'field.block',
        lineHeight: 'field',
        resize: 'vertical'
      }
    },
    description: {
      fontSize: 'hint',
      color: 'text.muted'
    },
    problem: {
      fontSize: 'hint',
      color: 'danger'
    }
  },
  variants: {
    labelPlacement: {
      above: {},
      inline: {
        root: {
          display: 'grid',
          gridTemplateColumns: 'auto minmax(0, 1fr)',
          alignItems: 'center',
          maxWidth: '100%'
        },
        input: {minWidth: '0'},
        description: {gridColumn: '1 / -1'},
        problem: {gridColumn: '1 / -1'}
      }
    }
  },
  defaultVariants: {labelPlacement: 'above'},
  staticCss: ['*']
});
