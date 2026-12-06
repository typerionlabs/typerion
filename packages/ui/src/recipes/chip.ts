import {defineRecipe} from '@pandacss/dev';

/** A quiet chip: a word or two beside a name, in muted ink on the inline-code well, never an alarm. */
export const chipRecipe = defineRecipe({
  className: 'chip',
  jsx: ['Chip'],
  base: {
    paddingBlock: 'chip.block',
    paddingInline: 'chip.inline',
    borderRadius: 'chip',
    backgroundColor: 'code.bg.inline',
    fontFamily: 'body',
    fontSize: 'chip',
    fontWeight: 'chip',
    lineHeight: 'chip',
    color: 'text.muted',
    whiteSpace: 'nowrap',
    // Contrast modes bound the chip, since a fill alone can't set it apart there.
    _moreContrast: {borderWidth: 'control', borderStyle: 'solid', borderColor: 'border'},
    _highContrast: {borderWidth: 'control', borderStyle: 'solid', borderColor: 'border'}
  }
});
