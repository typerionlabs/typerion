import {defineRecipe} from '@pandacss/dev';

/** A quiet chip: a word or two beside a name, in muted ink on the code background, never an alarm. */
export const chipRecipe = defineRecipe({
  className: 'chip',
  jsx: ['Chip'],
  base: {
    paddingBlock: 'chip.block',
    paddingInline: 'chip.inline',
    borderRadius: 'chip',
    backgroundColor: 'code.bg',
    fontFamily: 'body',
    fontSize: 'chip',
    fontWeight: 'chip',
    lineHeight: 'chip',
    color: 'text.muted',
    whiteSpace: 'nowrap',
    _highContrast: {borderWidth: 'control', borderStyle: 'solid', borderColor: 'border'}
  }
});
