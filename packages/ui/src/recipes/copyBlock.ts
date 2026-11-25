import {defineSlotRecipe} from '@pandacss/dev';

export const copyBlockRecipe = defineSlotRecipe({
  className: 'copyBlock',
  slots: ['root', 'text', 'actions', 'feedback', 'reserve'],
  base: {
    root: {minWidth: '0', maxWidth: 'pct100'},
    text: {
      margin: '0',
      padding: 'notice.inline',
      borderWidth: 'control',
      borderColor: 'border',
      borderStyle: 'solid',
      borderRadius: 'control',
      backgroundColor: 'surface',
      color: 'text',
      fontFamily: 'code',
      fontSize: 'hint',
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
      userSelect: 'text'
    },
    actions: {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 'control.inline',
      paddingTop: 'field.gap'
    },
    feedback: {
      display: 'grid',
      flex: '1',
      minWidth: 'notice.text',
      fontSize: 'hint',
      color: 'text.muted',
      '& > span': {gridArea: '1 / 1'}
    },
    reserve: {visibility: 'hidden'}
  }
});
