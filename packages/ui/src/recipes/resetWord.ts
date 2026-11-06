import {defineRecipe} from '@pandacss/dev';

/** The word beside a reset's icon, which a phone leaves out, since its name still says what it resets. */
export const resetWordRecipe = defineRecipe({
  className: 'reset-word',
  jsx: ['ResetButton'],
  base: {narrowDown: {display: 'none'}}
});
