import {defineSlotRecipe} from '@pandacss/dev';

export const brandMarkRecipe = defineSlotRecipe({
  className: 'brandMark',
  slots: ['pillar', 'orbit', 'satellite'],
  base: {
    pillar: {fill: 'brand.pillar'},
    orbit: {fill: 'brand.orbit'},
    satellite: {fill: 'brand.satellite'}
  }
});
