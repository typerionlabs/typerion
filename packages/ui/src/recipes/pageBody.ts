import {defineRecipe} from '@pandacss/dev';

/** One heading origin for framed pages and full-width readers, without narrowing reader content. */
export const pageBodyRecipe = defineRecipe({
  className: 'page-body',
  base: {
    '--page-heading-top': '{spacing.page.top}',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: 'page.gap',
    width: '100%',
    minWidth: '0',
    maxWidth: 'page.max',
    marginInline: 'auto',
    paddingBlockStart: 'var(--page-heading-top)',
    paddingBlockEnd: 'page.bottom',
    paddingInline: 'page',
    narrowDown: {'--page-heading-top': '{spacing.page.topNarrow}'}
  },
  variants: {
    region: {
      body: {'--page-body-top': 'var(--page-heading-top)'},
      reader: {
        '--page-body-top': '{spacing.page}',
        maxWidth: 'unset',
        gap: 'notebook',
        paddingBlock: 'page'
      },
      heading: {
        maxWidth: 'calc({sizes.page.max} - {spacing.page} * 2)',
        paddingInline: 'none',
        flexShrink: '0',
        paddingBlock: 'none',
        marginBlockStart: 'calc(var(--page-heading-top) - var(--page-body-top, var(--page-heading-top)))'
      }
    }
  },
  defaultVariants: {
    region: 'body'
  },
  staticCss: ['*']
});
