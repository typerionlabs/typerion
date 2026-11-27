import {defineSlotRecipe} from '@pandacss/dev';

/*
 * Constants.
 */

/** The most lines a card's description takes, so a long one never makes its card taller than its row. */
const DESCRIPTION_LINES = 3;

const DESCRIPTION_LAYOUT = {
  display: '-webkit-box',
  overflow: 'hidden',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: DESCRIPTION_LINES,
  fontSize: 'card.description'
} as const;

/*
 * Recipes.
 */

/**
 * A card whose title is its link, stretched over the whole card, so a thumb lands anywhere on it while
 * the link's name stays the title alone. It fills its row, as tall as its neighbour. A card says it opens
 * by its edge and its tint under a pointer, so it keeps the default cursor.
 */
export const cardRecipe = defineSlotRecipe({
  className: 'card',
  jsx: ['Card'],
  slots: ['root', 'preview', 'text', 'title', 'description'],
  base: {
    root: {
      position: 'relative',
      boxSizing: 'border-box',
      display: 'grid',
      alignContent: 'start',
      '--card-border-width': 'token(borderWidths.control)',
      '&[data-has-preview]': {
        paddingBlockStart: 'calc((100% - 2 * var(--card-border-width)) / (token(aspectRatios.1200x630)))'
      },
      // Attributes arrive with the card's opening tag, before its streamed children.
      _before: {
        content: 'attr(data-title)',
        visibility: 'hidden',
        gridArea: '1 / 1',
        paddingBlockStart: 'card.block',
        paddingInline: 'card.inline',
        fontWeight: 'card.title'
      },
      '&:not([data-description])::before': {paddingBlockEnd: 'card.block'},
      '&[data-description]::after': {
        ...DESCRIPTION_LAYOUT,
        content: 'attr(data-description)',
        visibility: 'hidden',
        gridArea: '2 / 1',
        marginBlockStart: 'card.gap',
        marginBlockEnd: 'card.block',
        marginInline: 'card.inline'
      },
      minWidth: '0',
      overflow: 'hidden',
      color: 'text',
      backgroundColor: 'surface',
      '--card-description-ink': 'token(colors.text.muted)',
      borderWidth: 'var(--card-border-width)',
      borderStyle: 'solid',
      borderColor: 'border',
      borderRadius: 'card',
      // The card shows its link's states, which React Aria marks on the link and never as a hover after
      // a touch. Forced colors drop the tints, so there a press shows by its edge, as a hover does.
      '&:has([data-hovered]:not([data-pressed]))': {borderColor: 'accent', bgGradient: 'hoverTint'},
      '&:has([data-pressed])': {
        bgGradient: 'pressedTint',
        '--card-description-ink': 'token(colors.text)',
        _highContrast: {borderColor: 'accent'}
      },
      '&:has([data-focus-visible])': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.offset'
      },
      _moreContrast: {'--card-border-width': 'token(borderWidths.control.more)'}
    },
    // The root reserves this image's height even before its opening tag arrives.
    preview: {
      position: 'absolute',
      insetBlockStart: '0',
      insetInline: '0',
      display: 'block',
      aspectRatio: '1200x630',
      overflow: 'hidden',
      borderBlockEndWidth: 'control',
      borderBlockEndStyle: 'solid',
      borderBlockEndColor: 'border',
      '& img': {display: 'block', width: 'pct100', height: 'auto'}
    },
    text: {
      gridArea: '1 / 1 / 3 / 2',
      display: 'flex',
      flexDirection: 'column',
      gap: 'card.gap',
      paddingBlock: 'card.block',
      paddingInline: 'card.inline'
    },
    // The link, stretched over the whole card.
    title: {
      cursor: 'default',
      fontWeight: 'card.title',
      color: 'inherit',
      textDecoration: 'none',
      outline: 'none',
      _after: {content: '""', position: 'absolute', inset: '0'}
    },
    description: {
      ...DESCRIPTION_LAYOUT,
      color: 'var(--card-description-ink)'
    }
  }
});
