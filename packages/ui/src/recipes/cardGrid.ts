import {defineRecipe} from '@pandacss/dev';

import {cardGridLayout} from '#/cardGridLayout.ts';

/**
 * Cards in a list, two a row once each is at least `card.min` wide, and never more than two, so a
 * card's preview stays large enough to read.
 */
export const cardGridRecipe = defineRecipe({
  className: 'card-grid',
  jsx: ['CardGrid'],
  base: cardGridLayout
});
