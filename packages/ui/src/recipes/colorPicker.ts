import {defineSlotRecipe} from '@pandacss/dev';

import {SWATCH_COLOR_VAR} from '#/theme/controlVars.ts';
import {ACTIVE_FEEDBACK, ACTIVE_HOVER_FEEDBACK, HOVER_FEEDBACK, PRESSED_FEEDBACK} from '#/theme/tints.ts';

/*
 * Constants.
 */

/** A thumb on the area or the track: a white ring with a dark edge, readable on any color. */
const COLOR_THUMB = {
  boxSizing: 'border-box',
  width: 'colorThumb',
  height: 'colorThumb',
  borderWidth: 'focusRing',
  borderStyle: 'solid',
  borderColor: 'colorThumb',
  borderRadius: 'pill',
  boxShadow: 'colorThumb',
  forcedColorAdjust: 'none',
  _focusVisible: {
    outlineWidth: 'focusRing',
    outlineStyle: 'solid',
    outlineColor: 'focusRing',
    outlineOffset: 'focusRing.offset'
  },
  '&[data-dragging]': {width: 'colorThumb.dragged', height: 'colorThumb.dragged'}
} as const;

/*
 * Recipes.
 */

/**
 * A color's field, its swatch and its hex in one box drawn as a text box
 * is, under its name, and the area and hue track of the picker it opens.
 * The colors the reader picks keep their own colors in forced colors.
 */
export const colorPickerRecipe = defineSlotRecipe({
  className: 'color-picker',
  jsx: ['ColorPicker'],
  slots: [
    'root',
    'label',
    'line',
    'field',
    'swatchButton',
    'swatch',
    'hex',
    'area',
    'thumb',
    'hueTrack',
    'reset'
  ],
  base: {
    root: {display: 'grid', rowGap: 'authorControl.name', minWidth: '0'},
    label: {fontFamily: 'code', fontSize: 'authorControl', color: 'text'},
    line: {
      display: 'flex',
      alignItems: 'center',
      gap: 'authorControl.gap',
      minWidth: '0',
      narrowDown: {'& > div:first-child': {flex: '1', minWidth: '0'}}
    },
    field: {
      boxSizing: 'border-box',
      display: 'inline-flex',
      alignItems: 'center',
      gap: 'pickerField.gap',
      width: 'pickerField.color',
      maxWidth: '100%',
      narrowDown: {width: '100%'},
      paddingBlock: 'pickerField.block',
      paddingInlineStart: 'pickerField.block',
      paddingInlineEnd: 'pickerField.inline',
      fontFamily: 'code',
      fontSize: 'pickerField',
      lineHeight: 'tip',
      color: 'text',
      borderWidth: 'control',
      borderStyle: 'solid',
      borderColor: 'border',
      borderRadius: 'pickerField',
      _focusWithin: {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.field',
        borderColor: 'accent'
      },
      // Faded as a whole, so it reads as unavailable on a touch screen too.
      _disabled: {opacity: 'disabled', _highContrast: {color: 'text.disabled', borderColor: 'text.disabled'}},
      _moreContrast: {borderWidth: 'control.more'},
      _pointerCoarse: {minHeight: 'touchTarget', fontSize: 'field'}
    },
    swatchButton: {
      display: 'inline-grid',
      placeItems: 'center',
      flexShrink: '0',
      width: 'pickerButton',
      height: 'pickerButton',
      padding: 'pickerField.button',
      backgroundColor: 'transparent',
      borderStyle: 'none',
      borderRadius: 'pickerButton',
      outline: 'none',
      _nativeHover: {'&:not(:disabled)': HOVER_FEEDBACK},
      _hover: HOVER_FEEDBACK,
      _pressed: ACTIVE_FEEDBACK,
      _pressing: PRESSED_FEEDBACK,
      _expanded: ACTIVE_FEEDBACK,
      _activeHover: ACTIVE_HOVER_FEEDBACK,
      _disabled: {cursor: 'default'},
      '&:focus-visible': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.field'
      }
    },
    swatch: {
      width: '100%',
      height: '100%',
      borderRadius: 'swatch',
      backgroundColor: `var(${SWATCH_COLOR_VAR})`,
      boxShadow: 'swatchEdge',
      forcedColorAdjust: 'none'
    },
    // In the code face, so every color is the same width.
    hex: {
      minWidth: '0',
      width: '100%',
      padding: '0',
      margin: '0',
      font: 'inherit',
      color: 'inherit',
      backgroundColor: 'transparent',
      borderStyle: 'none',
      outline: 'none'
    },
    area: {
      width: 'colorArea',
      height: 'colorArea',
      flexShrink: '0',
      borderRadius: 'pickerField',
      forcedColorAdjust: 'none'
    },
    thumb: {...COLOR_THUMB, '[data-hue-track] > &': {top: '50%'}},
    hueTrack: {
      width: 'colorArea',
      height: 'hueTrack',
      borderRadius: 'pickerField',
      forcedColorAdjust: 'none'
    },
    // On a phone it ends its line, so the resets stand in one column.
    reset: {narrowDown: {marginInlineStart: 'auto'}}
  }
});
