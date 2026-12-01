import {defineSlotRecipe} from '@pandacss/dev';

export const switchControlRecipe = defineSlotRecipe({
  className: 'switch',
  jsx: ['Switch'],
  slots: ['root', 'track', 'thumb'],
  base: {
    root: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 'switch.gap',
      minWidth: '0',
      // An author control's name, in the code face, as every author control's is.
      fontFamily: 'code',
      fontSize: 'authorControl',
      color: 'text',
      cursor: 'default',
      _disabled: {color: 'text.muted', _highContrast: {color: 'text.disabled'}},
      _pointerCoarse: {minHeight: 'touchTarget'}
    },
    // Forced colors drop the fill, so the track opts out and draws its own with an edge.
    track: {
      position: 'relative',
      flex: 'none',
      width: 'switch.track.width',
      height: 'switch.track.height',
      borderRadius: 'pill',
      backgroundColor: 'toggle.track',
      forcedColorAdjust: 'none',
      // The native box's own state, so a switch flipped before hydration shows it before its code loads.
      ':has(input:checked) > &': {backgroundColor: 'accent'},
      '@media (hover: hover)': {
        '[data-hovered] > &': {backgroundColor: 'toggle.track.hover'},
        '[data-hovered]:has(input:checked) > &': {backgroundColor: 'toggle.track.onHover'}
      },
      // Forced colors drop the fade, so the system's color for what can't act says so instead.
      '[data-disabled] > &': {opacity: 'disabled', _highContrast: {borderColor: 'text.disabled'}},
      '[data-disabled]:has(input:checked) > &': {_highContrast: {backgroundColor: 'text.disabled'}},
      '[data-focus-visible] > &': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.offset'
      },
      _moreContrast: {borderWidth: 'control', borderStyle: 'solid', borderColor: 'text'},
      _highContrast: {borderWidth: 'control', borderStyle: 'solid', borderColor: 'border'}
    },
    thumb: {
      position: 'absolute',
      top: 'switch.inset',
      insetInlineStart: 'switch.inset',
      width: 'switch.thumb',
      height: 'switch.thumb',
      borderRadius: 'circle',
      backgroundColor: 'toggle.thumb',
      boxShadow: 'switchThumb',
      transitionProperty: 'transform',
      transitionDuration: 'short',
      transitionTimingFunction: 'out',
      ':has(input:checked) > * > &': {
        transform: 'translateX(calc({sizes.switch.track.width} - {sizes.switch.track.height}))',
        _highContrast: {backgroundColor: 'onAccent'}
      },
      '[data-disabled] > * > &': {_highContrast: {backgroundColor: 'text.disabled'}},
      '[data-disabled]:has(input:checked) > * > &': {_highContrast: {backgroundColor: 'surface'}}
    }
  }
});
