import {defineSlotRecipe} from '@pandacss/dev';

export const copyBlockRecipe = defineSlotRecipe({
  className: 'copyBlock',
  slots: ['root', 'block', 'text', 'actions', 'feedback', 'reserve'],
  base: {
    root: {minWidth: '0', maxWidth: 'pct100'},
    block: {
      display: 'grid',
      gridTemplateColumns: 'minmax(0, 1fr) auto',
      alignItems: 'start',
      borderWidth: 'control',
      borderColor: 'border',
      borderStyle: 'solid',
      borderRadius: 'control',
      backgroundColor: 'surface',
      color: 'text'
    },
    text: {
      display: 'flex',
      alignItems: 'center',
      minWidth: '0',
      minHeight: 'calc(token(sizes.control.md) + 2 * token(spacing.field.gap))',
      margin: '0',
      paddingInline: 'notice.inline',
      paddingBlock: 'field.gap',
      _pointerCoarse: {minHeight: 'calc(token(sizes.touchTarget) + 2 * token(spacing.field.gap))'},
      fontFamily: 'code',
      fontSize: 'hint',
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
      userSelect: 'text'
    },
    actions: {padding: 'field.gap'},
    feedback: {
      display: 'grid',
      minWidth: '0',
      paddingTop: 'field.gap',
      fontSize: 'hint',
      color: 'text.muted',
      '& > span': {gridArea: '1 / 1'}
    },
    reserve: {visibility: 'hidden'}
  }
});
