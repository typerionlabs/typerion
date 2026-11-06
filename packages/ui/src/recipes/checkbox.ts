import {defineSlotRecipe} from '@pandacss/dev';

export const checkboxRecipe = defineSlotRecipe({
  className: 'checkbox',
  jsx: ['Checkbox'],
  slots: ['root', 'box', 'mark'],
  base: {
    root: {
      display: 'flex',
      alignItems: 'center',
      gap: 'choice.gap',
      minWidth: '0',
      fontFamily: 'body',
      fontSize: 'choice',
      color: 'text',
      cursor: 'default',
      // The box fades to say it can't act, so the label stays legible.
      _disabled: {color: 'text.muted', _highContrast: {color: 'text.disabled'}},
      _pointerCoarse: {minHeight: 'touchTarget'}
    },
    // Forced colors would drop the fill that says it's on, so the box opts out and draws its own.
    box: {
      flex: 'none',
      display: 'grid',
      placeItems: 'center',
      width: 'checkbox.box',
      height: 'checkbox.box',
      borderWidth: 'checkbox',
      borderStyle: 'solid',
      borderColor: 'toggle.edge',
      borderRadius: 'checkbox',
      forcedColorAdjust: 'none',
      '@media (hover: hover)': {
        '[data-hovered]:not([data-selected], [data-disabled]) > &': {borderColor: 'text'}
      },
      '[data-selected] > &': {backgroundColor: 'accent', borderColor: 'accent'},
      // Forced colors drop the fade, so the system's color for what can't act says so instead.
      '[data-disabled] > &': {opacity: 'disabled', _highContrast: {borderColor: 'text.disabled'}},
      '[data-disabled][data-selected] > &': {_highContrast: {backgroundColor: 'text.disabled'}},
      '[data-focus-visible] > &': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.offset'
      },
      _moreContrast: {borderColor: 'text'}
    },
    mark: {
      width: 'checkbox.mark',
      height: 'checkbox.mark',
      color: 'onAccent',
      visibility: 'hidden',
      '[data-selected] > * > &': {visibility: 'visible'},
      '[data-disabled] > * > &': {_highContrast: {color: 'surface'}}
    }
  }
});
