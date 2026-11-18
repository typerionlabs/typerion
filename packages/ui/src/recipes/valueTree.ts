import {defineSlotRecipe} from '@pandacss/dev';

/**
 * An inspected value as rows of a key and a one-line preview, each level indented under the row that
 * opened it.
 */
export const valueTreeRecipe = defineSlotRecipe({
  className: 'valueTree',
  jsx: ['ValueTree'],
  slots: ['root', 'row', 'toggle', 'expander', 'opener', 'chevron', 'label', 'preview', 'note'],
  base: {
    root: {
      minWidth: '0',
      fontFamily: 'code',
      fontSize: 'valueTree',
      lineHeight: 'body',
      color: 'text',
      outline: 'none'
    },
    row: {
      position: 'relative',
      display: 'flex',
      alignItems: 'baseline',
      gap: 'valueTree.gap',
      minWidth: '0',
      minHeight: 'pointerTarget',
      paddingBlock: 'valueTree.block',
      // React Aria sets each row's level, which counts from one at the top.
      paddingInlineStart: 'calc((var(--tree-item-level) - 1) * {spacing.valueTree.indent})',
      borderRadius: 'row',
      cursor: 'default',
      outline: 'none',
      // Only a row that opens answers a press, so only it shows the pointer's tint.
      '&[data-has-child-items]': {_hover: {bgGradient: 'hoverTint'}},
      _focusVisible: {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.inside'
      },
      // Every row takes a finger's reach, whether or not it opens, so a value that becomes one that
      // opens, as a rerun or a page's first live run can make it, moves nothing.
      _pointerCoarse: {minHeight: 'touchTarget', alignItems: 'center'}
    },
    // A fixed column, so keys line up whether or not their row opens.
    toggle: {
      display: 'inline-flex',
      flex: 'none',
      alignSelf: 'center',
      width: 'icon.text',
      color: 'text.muted'
    },
    // The row is the control a pointer presses and a keyboard focuses. This button names the toggle
    // for a screen reader's touch exploration.
    expander: {
      display: 'inline-flex',
      padding: '0',
      color: 'inherit',
      backgroundColor: 'transparent',
      borderStyle: 'none'
    },
    // A resting row's control, over the whole row, so it takes a press anywhere on it as the tree's row
    // does, and adds nothing to the row's layout.
    opener: {
      position: 'absolute',
      inset: '0',
      padding: '0',
      backgroundColor: 'transparent',
      borderStyle: 'none',
      borderRadius: 'row',
      cursor: 'default',
      outline: 'none',
      // A native button, which React Aria doesn't mark, so the browser's own keyboard focus draws it.
      '&:focus-visible': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.inside'
      }
    },
    chevron: {display: 'inline-flex', _expanded: {transform: 'rotate(90deg)'}},
    label: {
      flex: 'none',
      color: 'syntax.type',
      _after: {content: "' ='", color: 'text.muted'},
      '&[data-separator=arrow]': {_after: {content: "' =>'"}}
    },
    preview: {
      minWidth: '0',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap'
    },
    note: {color: 'text.muted', fontFamily: 'body'}
  }
});
