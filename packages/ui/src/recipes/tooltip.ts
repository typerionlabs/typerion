import {defineRecipe} from '@pandacss/dev';

/** A control's short name, inverted from the page so it stands off whatever it covers, in either mode. */
export const tooltipRecipe = defineRecipe({
  className: 'tooltip',
  base: {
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
  }
});
