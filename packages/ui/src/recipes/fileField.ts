import {defineSlotRecipe} from '@pandacss/dev';

/*
 * Constants.
 */

/*
 * Every line has a set height, so the field is as tall with a file as without one, and only its border
 * and its contents change. Its height is the taller state's, for each layout.
 */
const LINES = '(token(lineHeights.file.title) + token(spacing.file.lines) + token(lineHeights.file.hint))';
const FRAME = '(2 * token(spacing.file.room) + 2 * token(borderWidths.file))';
const ACTIONS_LINE = 'token(spacing.file.rowGap)';

const EMPTY = '&[data-state="empty"]';
const EMPTY_ZONE = '[data-state="empty"] &';
const DROP_TARGET = '[data-drop-target] &';

/*
 * Recipes.
 */

/**
 * A file field, as wide as its container: a dashed zone to drop a file on while empty, and a plain box
 * once it holds one. A file dragged over it tints it in the accent. A touch screen has nothing to drop,
 * so the empty zone there is its button alone, centered under the types it takes.
 */
export const fileFieldRecipe = defineSlotRecipe({
  className: 'file-field',
  slots: ['zone', 'icon', 'lines', 'dropLine', 'name', 'hint', 'actions', 'action', 'refusal'],
  base: {
    zone: {
      boxSizing: 'border-box',
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      flexWrap: 'wrap',
      rowGap: 'file.rowGap',
      columnGap: 'file.columnGap',
      width: 'pct100',
      minHeight: `calc(${FRAME} + ${LINES})`,
      paddingBlock: 'file.room',
      paddingInline: 'file.inline',
      borderWidth: 'file',
      borderStyle: 'dashed',
      borderColor: 'border',
      borderRadius: 'file',
      outline: 'none',
      '&[data-state="chosen"]': {borderStyle: 'solid'},
      '&[data-drop-target]': {borderColor: 'accent', borderStyle: 'dashed', backgroundColor: 'dropTint'},
      // Beside the name, the actions take a line of their own.
      narrowDown: {minHeight: `calc(${FRAME} + ${LINES} + ${ACTIONS_LINE} + token(sizes.control.md))`},
      // Each width has its own height, so the narrow one never loses to the wide one in the cascade.
      _pointerCoarse: {
        narrow: {
          minHeight: `calc(${FRAME} + token(lineHeights.file.hint) + token(spacing.file.phone) + token(sizes.touchTarget))`
        },
        [EMPTY]: {flexDirection: 'column', justifyContent: 'center', gap: 'file.phone'},
        narrowDown: {minHeight: `calc(${FRAME} + ${LINES} + ${ACTIONS_LINE} + token(sizes.touchTarget))`}
      }
    },
    icon: {
      color: 'text.muted',
      [DROP_TARGET]: {color: 'accent'},
      _pointerCoarse: {[EMPTY_ZONE]: {display: 'none'}}
    },
    lines: {
      display: 'grid',
      gap: 'file.lines',
      flex: '1 1 token(sizes.file.lines)',
      minWidth: '0',
      _pointerCoarse: {[EMPTY_ZONE]: {order: '1', flex: 'none', textAlign: 'center'}}
    },
    dropLine: {
      fontFamily: 'body',
      fontSize: 'file.drop',
      lineHeight: 'file.title',
      color: 'text',
      _pointerCoarse: {display: 'none'}
    },
    name: {
      fontFamily: 'code',
      fontSize: 'file.name',
      lineHeight: 'file.title',
      color: 'text',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap'
    },
    hint: {
      fontFamily: 'body',
      fontSize: 'file.hint',
      lineHeight: 'file.hint',
      color: 'text.muted',
      fontVariantNumeric: 'tabular-nums',
      '&[data-tone="error"]': {color: 'danger'}
    },
    actions: {
      display: 'flex',
      gap: 'file.actions',
      marginInlineStart: 'auto',
      // Under the name on a phone, each half the line, so both are a thumb wide.
      narrowDown: {flexBasis: 'pct100', [EMPTY_ZONE]: {flexBasis: 'auto', marginInlineStart: '0'}}
    },
    action: {narrowDown: {flex: '1 1 0'}},
    // A line of its own under the button, in the row the button sits in.
    refusal: {
      flexBasis: 'pct100',
      fontFamily: 'body',
      fontSize: 'file.hint',
      lineHeight: 'file.hint',
      color: 'danger',
      overflowWrap: 'anywhere'
    }
  }
});
