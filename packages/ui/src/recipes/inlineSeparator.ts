import {defineRecipe} from '@pandacss/dev';

export const inlineSeparatorRecipe = defineRecipe({
  className: 'inline-separator',
  base: {display: 'inline', whiteSpace: 'pre'},
  staticCss: ['*']
});
