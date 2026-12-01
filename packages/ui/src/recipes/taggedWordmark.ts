import {defineSlotRecipe} from '@pandacss/dev';

export const taggedWordmarkRecipe = defineSlotRecipe({
  className: 'tagged-wordmark',
  slots: ['root', 'tag'],
  base: {
    root: {display: 'inline-flex', alignItems: 'center', flex: 'none', gap: '1', whiteSpace: 'nowrap'},
    tag: {fontFamily: 'body', fontSize: 'pageBrand', lineHeight: 'body', color: 'text.muted'}
  }
});
