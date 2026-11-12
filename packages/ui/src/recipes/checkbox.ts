import {defineSlotRecipe} from '@pandacss/dev';

/** A checkbox's square box and a radio's round one share their look, edge and states. */
export const checkboxRecipe = defineSlotRecipe({
  className: 'checkbox',
  jsx: ['Checkbox', 'Radio'],
  slots: ['root', 'box', 'mark', 'label'],
  base: {
    root: {
      // Positioned, so React Aria's hidden input lies inside the choice, not where the page puts it.
      position: 'relative',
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
      // A hidden label keeps its layout width while a finger reaches past it.
      _pointerCoarse: {
        minHeight: 'touchTarget',
        _after: {
          content: '""',
          position: 'absolute',
          insetBlock: '0',
          left: '50%',
          width: '100%',
          minWidth: 'touchTarget',
          transform: 'translateX(-50%)'
        }
      }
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
      '[data-selected] > &, [data-indeterminate] > &': {backgroundColor: 'accent', borderColor: 'accent'},
      // Forced colors drop the fade, so the system's color for what can't act says so instead.
      '[data-disabled] > &': {opacity: 'disabled', _highContrast: {borderColor: 'text.disabled'}},
      '[data-disabled]:is([data-selected], [data-indeterminate]) > &': {
        _highContrast: {backgroundColor: 'text.disabled'}
      },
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
      '[data-selected] > * > &, [data-indeterminate] > * > &': {visibility: 'visible'},
      '[data-disabled] > * > &': {_highContrast: {color: 'surface'}}
    },
    // Keeps inline links above the label's expanded press area.
    label: {_pointerCoarse: {zIndex: 'lifted'}}
  },
  variants: {
    shape: {
      square: {},
      // A radio's dot, sized as a share of its box, in place of a check.
      round: {
        box: {borderRadius: 'circle'},
        mark: {width: 'radio.dot', height: 'radio.dot', borderRadius: 'circle', backgroundColor: 'onAccent'}
      }
    },
    labelVisibility: {shown: {}, hidden: {label: {srOnly: true}}}
  },
  defaultVariants: {shape: 'square', labelVisibility: 'shown'},
  // Its components pick both at run time, which static extraction can't see.
  staticCss: ['*']
});
