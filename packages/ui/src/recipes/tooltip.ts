import {defineSlotRecipe} from '@pandacss/dev';

/** A control's short name, inverted from the page so it stands off whatever it covers, in either mode. */
export const tooltipRecipe = defineSlotRecipe({
  className: 'tooltip',
  slots: ['anchor', 'tooltip', 'shortcut'],
  base: {
    // Hears the pointer and focus reach its control without a box of its own, so layout stays the control's.
    anchor: {display: 'contents'},
    tooltip: {
      paddingBlock: 'tooltip.block',
      paddingInline: 'tooltip.inline',
      fontFamily: 'body',
      fontSize: 'tooltip',
      color: 'tooltip.text',
      backgroundColor: 'tooltip.bg',
      borderRadius: 'tooltip',
      boxShadow: 'tooltip',
      pointerEvents: 'none',
      _highContrast: {borderWidth: 'control', borderStyle: 'solid', borderColor: 'border'}
    },
    shortcut: {
      marginInlineStart: 'tooltip.shortcut',
      color: 'tooltip.muted'
    }
  }
});
