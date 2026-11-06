import {defineSlotRecipe} from '@pandacss/dev';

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
      color: 'text'
    },
    input: {
      width: '100%',
      height: 'field',
      paddingInline: 'field.inline',
      fontFamily: 'body',
      fontSize: 'field',
      color: 'text',
      backgroundColor: 'surface',
      borderWidth: 'control',
      borderStyle: 'solid',
      borderColor: 'border',
      borderRadius: 'control',
      outline: 'none',
      _focus: {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.field'
      },
      // React Aria marks a field invalid once its problem shows, never for an empty required field the
      // reader hasn't reached yet, as the native `:invalid` would.
      '&[data-invalid]': {borderColor: 'danger'},
      _moreContrast: {borderWidth: 'control.more'},
      _pointerCoarse: {height: 'touchTarget'},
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
  }
});
