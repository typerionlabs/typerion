import {defineSlotRecipe} from '@pandacss/dev';

/** A long list of options, each row a checkbox's box beside its words, under a search that narrows it. */
export const multiSelectRecipe = defineSlotRecipe({
  className: 'multi-select',
  jsx: ['MultiSelect'],
  slots: ['actions', 'panel', 'list', 'row', 'words', 'empty'],
  base: {
    actions: {display: 'flex', flexWrap: 'wrap', gap: 'pills.gap'},
    panel: {
      display: 'grid',
      rowGap: 'popover.snug',
      width: 'searchField',
      maxWidth: '100%'
    },
    // A fixed height, so the popover keeps its size as a search narrows the list.
    list: {
      height: 'optionList',
      overflow: 'auto',
      outline: 'none'
    },
    // Forced colors drop the tint, so the row under the keyboard's focus draws a ring there instead.
    row: {
      display: 'flex',
      alignItems: 'center',
      gap: 'choice.gap',
      paddingBlock: 'row.block',
      paddingInline: 'row.inline',
      fontFamily: 'body',
      fontSize: 'row',
      color: 'text',
      borderRadius: 'row',
      cursor: 'default',
      outline: 'none',
      _hover: {bgGradient: 'hoverTint'},
      _focus: {
        bgGradient: 'hoverTint',
        _highContrast: {
          outlineWidth: 'focusRing',
          outlineStyle: 'solid',
          outlineColor: 'focusRing',
          outlineOffset: 'focusRing.inside'
        }
      },
      _pointerCoarse: {minHeight: 'touchTarget'}
    },
    words: {
      minWidth: '0',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap'
    },
    empty: {
      margin: '0',
      paddingBlock: 'row.block',
      paddingInline: 'row.inline',
      fontFamily: 'body',
      fontSize: 'row',
      color: 'text.muted'
    }
  }
});
