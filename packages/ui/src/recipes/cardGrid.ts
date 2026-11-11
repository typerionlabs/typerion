import {defineRecipe} from '@pandacss/dev';

/**
 * Cards in a list, two a row once each is at least `card.min` wide, and never more than two, so a
 * card's preview stays large enough to read.
 */
export const cardGridRecipe = defineRecipe({
  className: 'card-grid',
  jsx: ['CardGrid'],
  base: {
    listStyle: 'none',
    margin: '0',
    padding: '0',
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fill, minmax(min(100%, max(token(sizes.card.min), calc((100% - token(spacing.cardGrid.gap)) / 2))), 1fr))',
    gap: 'cardGrid.gap'
  }
});
