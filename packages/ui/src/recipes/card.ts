import {defineSlotRecipe} from '@pandacss/dev';

/*
 * Constants.
 */

/** The most lines a card's description takes, so a long one never makes its card taller than its row. */
const DESCRIPTION_LINES = 3;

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
      display: 'flex',
      flexDirection: 'column',
      // A streamed preview can arrive before its text. Every card keeps at least one title line.
      '&[data-has-preview]': {
        display: 'grid',
        alignContent: 'start',
        gridTemplateRows: 'auto minmax(calc(1lh + 2 * token(spacing.card.block)), auto)'
      },
      minWidth: '0',
      overflow: 'hidden',
      color: 'text',
      backgroundColor: 'surface',
      '--card-description-ink': 'token(colors.text.muted)',
      borderWidth: 'control',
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
      _moreContrast: {borderWidth: 'control.more'}
    },
    // Keeps the preview's shape before its image arrives, so nothing below it moves.
    preview: {
      display: 'block',
      aspectRatio: '1200x630',
      overflow: 'hidden',
      borderBlockEndWidth: 'control',
      borderBlockEndStyle: 'solid',
      borderBlockEndColor: 'border',
      '& img': {display: 'block', width: 'pct100', height: 'auto'}
    },
    text: {
      gridRow: '2',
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
      display: '-webkit-box',
      overflow: 'hidden',
      WebkitBoxOrient: 'vertical',
      WebkitLineClamp: DESCRIPTION_LINES,
      fontSize: 'card.description',
      color: 'var(--card-description-ink)'
    }
  }
});
