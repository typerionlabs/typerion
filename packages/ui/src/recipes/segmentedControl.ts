import {defineSlotRecipe} from '@pandacss/dev';

import {PILL_PLACE_VARS} from '#/theme/segmentPill.ts';

/*
 * Constants.
 */

/** The forced-colors mark of the chosen option, since forced colors drop a pill's fill and shadow. */
const CHOSEN_OUTLINE = {
  outlineWidth: 'focusRing',
  outlineStyle: 'solid',
  outlineColor: 'accent',
  outlineOffset: 'focusRing.inside'
} as const;

/*
 * Recipes.
 */

/**
 * Until the pill has measured its place, as before the page's
 * code runs, the chosen option draws the pill's look itself.
 */
export const segmentedControlRecipe = defineSlotRecipe({
  className: 'segmented-control',
  jsx: ['SegmentedControl', 'IconSegmentedControl'],
  slots: ['track', 'pill', 'segment'],
  base: {
    track: {
      position: 'relative',
      display: 'inline-flex',
      alignItems: 'center',
      flexShrink: '0',
      width: 'fit-content',
      // A finger's reach comes from the options, so the track keeps a bar's height.
      height: 'control.md',
      padding: 'segment.inset',
      fontFamily: 'body',
      fontSize: 'control',
      fontWeight: 'control',
      lineHeight: 'control',
      whiteSpace: 'nowrap',
      bgGradient: 'hoverTint',
      borderRadius: 'control',
      _disabled: {opacity: 'disabled'}
    },
    pill: {
      position: 'absolute',
      insetBlock: 'segment.inset',
      left: '0',
      width: `var(${PILL_PLACE_VARS.width})`,
      transform: `translateX(var(${PILL_PLACE_VARS.offset}))`,
      backgroundColor: 'raised',
      borderRadius: 'segment',
      boxShadow: 'segmentPill',
      '&[data-slide]': {
        transitionProperty: 'transform, width',
        transitionDuration: 'slide',
        transitionTimingFunction: 'out',
        _motionReduce: {transitionProperty: 'none'}
      },
      ':not([data-placed]) > &': {visibility: 'hidden'},
      _highContrast: CHOSEN_OUTLINE
    },
    segment: {
      position: 'relative',
      display: 'inline-flex',
      alignItems: 'center',
      gap: 'segment.gap',
      height: '100%',
      paddingInline: 'segment.inline',
      font: 'inherit',
      color: 'text.muted',
      '[data-moving] &': {color: 'text'},
      backgroundColor: 'transparent',
      borderStyle: 'none',
      borderRadius: 'segment',
      cursor: 'default',
      _hover: {color: 'text'},
      '&:not([data-selected])': {_hover: {bgGradient: 'hoverTint'}},
      _selected: {
        color: 'text',
        backgroundColor: 'raised',
        boxShadow: 'segmentPill',
        _highContrast: CHOSEN_OUTLINE
      },
      '[data-placed] &[data-selected]': {
        backgroundColor: 'transparent',
        boxShadow: 'none',
        _highContrast: {outline: 'none'}
      },
      _focusVisible: {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.inside'
      },
      // Extends the touch target without changing the box the pill measures.
      _pointerCoarse: {
        _after: {content: '""', position: 'absolute', insetBlock: 'segment.tapOutset', insetInline: '0'}
      }
    }
  },
  variants: {
    show: {
      iconAndLabel: {},
      icon: {
        segment: {
          justifyContent: 'center',
          width: 'segment',
          height: 'segment',
          paddingInline: '0',
          _pointerCoarse: {_after: {insetInline: 'segment.tapOutset.icon'}}
        }
      }
    }
  },
  defaultVariants: {show: 'iconAndLabel'},
  // Its component picks how options show at run time, which static extraction can't see.
  staticCss: ['*']
});
