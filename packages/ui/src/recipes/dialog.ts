import {defineSlotRecipe} from '@pandacss/dev';

import {OVERLAY_FOCUS_RING} from '#/theme/overlayFocus.ts';
import {BACKDROP_MOTION, DIALOG_MOTION} from '#/theme/overlayMotion.ts';

/** A dialog over a dimmed page, as every confirmation and the settings are drawn. */
export const dialogRecipe = defineSlotRecipe({
  className: 'dialog',
  slots: ['overlay', 'modal', 'dialog', 'header', 'heading', 'body', 'problem', 'actions'],
  base: {
    overlay: {
      ...BACKDROP_MOTION,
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
      ...DIALOG_MOTION,
      width: 'pct100',
      maxWidth: 'dialog',
      maxHeight: 'calc(100dvh - 2 * token(spacing.dialog.edge))',
      overflow: 'hidden',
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
      maxHeight: 'calc(100dvh - 2 * token(spacing.dialog.edge) - 2 * token(borderWidths.control))',
      minHeight: '0',
      outline: 'none',
      ...OVERLAY_FOCUS_RING
    },
    header: {
      display: 'flex',
      alignItems: 'center',
      flexShrink: '0',
      gap: 'dialog.gap',
      paddingBlock: 'dialog.close',
      paddingInlineStart: 'dialog',
      paddingInlineEnd: 'dialog.close',
      _pointerCoarse: {paddingBlock: 'dialog.close.coarse', paddingInlineEnd: 'dialog.close.coarse'},
      borderBottomWidth: 'control',
      borderBottomStyle: 'solid',
      borderBottomColor: 'border'
    },
    heading: {
      margin: '0',
      flex: '1',
      minWidth: '0',
      overflowWrap: 'anywhere',
      fontFamily: 'heading',
      fontWeight: 'heading',
      fontSize: 'dialogHeading'
    },
    body: {
      display: 'flex',
      flexDirection: 'column',
      gap: 'dialog.gap',
      minHeight: '0',
      overflowY: 'auto',
      scrollbarGutter: 'stable',
      padding: 'dialog'
    },
    problem: {margin: '0', color: 'danger'},
    actions: {
      display: 'flex',
      justifyContent: 'flex-end',
      flexWrap: 'wrap',
      gap: 'dialog.actions',
      flexShrink: '0',
      padding: 'dialog',
      paddingTop: 'dialog.actionsTop'
    }
  },
  variants: {
    size: {
      standard: {},
      sections: {
        modal: {
          maxWidth: 'sectionedDialog',
          height: 'sectionedDialogHeight',
          maxHeight: 'calc(100dvh - 2 * token(spacing.dialog.edge))',
          overflow: 'hidden'
        },
        dialog: {height: 'pct100', minHeight: '0'},
        body: {flex: '1', padding: '0', overflow: 'hidden', scrollbarGutter: 'auto'}
      }
    }
  }
});
