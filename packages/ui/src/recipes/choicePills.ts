import {defineSlotRecipe} from '@pandacss/dev';

import {CONTROL_HEAD} from '#/recipes/controlHead.ts';
import {SWATCH_COLOR_VAR} from '#/theme/controlVars.ts';

/*
 * Recipes.
 */

/**
 * One pill per option, in a row that wraps, so every option shows on every screen and the control keeps
 * one form at every width. The pills draw a segmented control's look apart: each rests recessed in the
 * hover's tint, and a picked one is raised, as the segmented control's pill is.
 */
export const choicePillsRecipe = defineSlotRecipe({
  className: 'choice-pills',
  jsx: ['ChoicePills'],
  slots: ['root', 'legend', 'pills', 'pill', 'input', 'face', 'swatch', 'icon'],
  base: {
    root: {
      display: 'grid',
      justifyItems: 'start',
      rowGap: 'authorControl.name',
      minWidth: '0',
      margin: '0',
      padding: '0',
      borderStyle: 'none',
      // Faded as a whole, so it reads as unavailable on a touch screen too.
      _disabled: {opacity: 'disabled'}
    },
    // An author control's label row. A legend sits outside its fieldset's grid, so it carries the gap
    // to the pills itself.
    legend: {
      ...CONTROL_HEAD,
      width: '100%',
      padding: '0',
      marginBlockEnd: 'authorControl.name',
      _pointerCoarse: {marginBlockEnd: 'authorControl.coarseGap'}
    },
    pills: {
      display: 'flex',
      flexWrap: 'wrap',
      minWidth: '0',
      maxWidth: '100%',
      gap: 'pills.gap',
      _pointerCoarse: {rowGap: 'pills.coarseRow'}
    },
    // A label round a hidden input, so a tap anywhere on it picks. On a touch screen it reaches a
    // finger's size past its face, as a small button does.
    pill: {
      position: 'relative',
      display: 'inline-flex',
      alignItems: 'center',
      minWidth: '0',
      maxWidth: '100%',
      minHeight: 'control.sm',
      paddingBlock: 'control.block.sm',
      paddingInline: 'control.inline.sm',
      fontFamily: 'body',
      fontSize: 'control.sm',
      fontWeight: 'control',
      lineHeight: 'control',
      color: 'text.muted',
      whiteSpace: 'normal',
      bgGradient: 'hoverTint',
      borderWidth: 'control',
      borderStyle: 'solid',
      borderColor: 'transparent',
      borderRadius: 'control',
      cursor: 'default',
      '&:active:not(:has(input:disabled))': {bgGradient: 'pressedTint', color: 'text'},
      '@media (hover: hover)': {
        '&:hover:not(:has(input:checked, input:disabled))': {color: 'text', bgGradient: 'activeTint'}
      },
      '&:has(input:checked)': {
        color: 'text',
        backgroundColor: 'raised',
        backgroundImage: 'none',
        boxShadow: 'chipPill',
        // Forced colors drop the fill and the shadow, so a picked pill's edge says so instead.
        _highContrast: {borderColor: 'accent', borderWidth: 'control.more'}
      },
      // Forced colors drop the fade, so the system's color for what can't act says so instead.
      '&:has(input:disabled)': {_highContrast: {color: 'text.disabled', borderColor: 'text.disabled'}},
      // The input is out of sight, so its pill draws the keyboard's ring.
      '&:has(input:focus-visible)': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.offset'
      },
      _pointerCoarse: {
        _after: {
          content: '""',
          position: 'absolute',
          inset: 'calc(min(0px, (100% - token(sizes.touchTarget)) / 2))'
        }
      }
    },
    // Out of sight but in the tab order, so the group keeps its keyboard and screen reader behaviour.
    input: {
      position: 'absolute',
      inset: '0',
      margin: '0',
      opacity: '0'
    },
    // An icon and its words as one inline run, so the icon sits on the text's baseline rather than on the
    // centre of a flex line, which is above the lowercase letters.
    face: {display: 'inline-block', minWidth: '0', overflowWrap: 'anywhere'},
    // Inline, since the reset draws every `svg` as a block of its own, which would stand above the words.
    icon: {display: 'inline-block', marginInlineEnd: 'pills.icon', verticalAlign: 'baseline'},
    // A series' color, as the chart draws it, ringed in the page's color so it shows on a picked pill's
    // fill as on an unpicked one. Forced colors keep it, since the color is what it says.
    swatch: {
      display: 'inline-block',
      width: 'swatch.dot',
      height: 'swatch.dot',
      marginInlineEnd: 'pills.swatch',
      borderRadius: 'circle',
      backgroundColor: `var(${SWATCH_COLOR_VAR})`,
      boxShadow: 'swatchRing',
      forcedColorAdjust: 'none'
    }
  }
});
