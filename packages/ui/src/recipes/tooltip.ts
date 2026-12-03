import {defineSlotRecipe} from '@pandacss/dev';

import {TOOLTIP_MOTION} from '#/theme/overlayMotion.ts';

/**
 * A control's name or a toggletip's sentences, inverted from the page so it stands off whatever it covers.
 */
export const tooltipRecipe = defineSlotRecipe({
  className: 'tooltip',
  slots: ['anchor', 'tooltip', 'shortcut'],
  base: {
    // Hears the pointer and focus reach its control without a box of its own, so layout stays the control's.
    anchor: {display: 'contents'},
    tooltip: {
      ...TOOLTIP_MOTION,
      paddingBlock: 'tooltip.block',
      paddingInline: 'tooltip.inline',
      fontFamily: 'body',
      fontSize: 'tooltip',
      color: 'tooltip.text',
      backgroundColor: 'tooltip.bg',
      borderRadius: 'tooltip',
      boxShadow: 'tooltip',
      pointerEvents: 'none',
      // Capped, so a long name, such as a cell's, wraps inside a phone's window rather than running past
      // it, even where it has no break of its own.
      maxWidth: 'tip',
      overflowWrap: 'anywhere',
      whiteSpace: 'pre-line',
      _highContrast: {borderWidth: 'control', borderStyle: 'solid', borderColor: 'border'}
    },
    shortcut: {
      marginInlineStart: 'tooltip.shortcut',
      color: 'tooltip.muted'
    }
  },
  variants: {
    kind: {
      name: {},
      tip: {tooltip: {lineHeight: 'tip'}}
    }
  },
  defaultVariants: {kind: 'name'},
  // Its components pick the kind at run time, which static extraction can't see.
  staticCss: ['*']
});
