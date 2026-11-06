import {defineSlotRecipe} from '@pandacss/dev';

/** A dialog over a dimmed page, as every confirmation and the settings are drawn. */
export const dialogRecipe = defineSlotRecipe({
  className: 'dialog',
  slots: ['overlay', 'modal', 'dialog', 'heading', 'problem', 'actions'],
  base: {
    overlay: {
      position: 'fixed',
      inset: '0',
      zIndex: 'dialog',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 'dialog.edge',
      backgroundColor: 'scrim'
    },
    modal: {
      width: 'pct100',
      maxWidth: 'dialog',
      maxHeight: 'pct100',
      overflowY: 'auto',
      color: 'text',
      backgroundColor: 'surface',
      borderWidth: 'control',
      borderStyle: 'solid',
      borderColor: 'border',
      borderRadius: 'dialog',
      boxShadow: 'dialog'
    },
    dialog: {
      display: 'flex',
      flexDirection: 'column',
      gap: 'dialog.gap',
      padding: 'dialog',
      outline: 'none'
    },
    heading: {
      margin: '0',
      fontFamily: 'heading',
      fontWeight: 'heading',
      fontSize: 'dialogHeading'
    },
    problem: {margin: '0', color: 'danger'},
    actions: {
      display: 'flex',
      justifyContent: 'flex-end',
      flexWrap: 'wrap',
      gap: 'dialog.actions',
      paddingTop: 'dialog.actionsTop'
    }
  }
});
