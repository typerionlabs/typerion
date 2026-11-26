import {defineRecipe} from '@pandacss/dev';

/** The PoC's centered page frame, shared by app pages and public notebook listings. */
export const pageBodyRecipe = defineRecipe({
  className: 'page-body',
  base: {
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: 'page.gap',
    width: '100%',
    minWidth: '0',
    maxWidth: 'page.max',
    marginInline: 'auto',
    paddingBlockStart: 'page.top',
    paddingBlockEnd: 'page.bottom',
    paddingInline: 'page',
    narrowDown: {paddingBlockStart: 'page.topNarrow'}
  }
});
