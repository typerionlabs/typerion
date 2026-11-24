import {defineSlotRecipe} from '@pandacss/dev';

import {OVERLAY_FOCUS_RING} from '#/theme/overlayFocus.ts';

/*
 * Constants.
 */

const COVERING = {
  position: 'fixed',
  insetBlockStart: '{sizes.pageBar}',
  insetBlockEnd: '0',
  insetInlineEnd: '0',
  height: 'auto'
} as const;

/*
 * Recipes.
 */

/**
 * A panel that pushes while the page can still split its cells, then covers it without taking a column.
 * The border and layer stay the same, with no shadow or scrim. Below `panelSheet` it becomes a sheet.
 */
export const sidePanelRecipe = defineSlotRecipe({
  className: 'sidePanel',
  slots: ['slot', 'panel', 'content', 'header', 'heading', 'actions', 'body'],
  base: {
    slot: {position: 'sticky', top: '{sizes.pageBar}', zIndex: 'panel', flex: 'none'},
    panel: {
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      gap: 'sidePanel.gap',
      width: 'sidePanel',
      padding: 'sidePanel',
      overflowY: 'auto',
      color: 'text',
      backgroundColor: 'surface',
      borderInlineStartWidth: 'sidePanel',
      borderInlineStartStyle: 'solid',
      borderInlineStartColor: 'border',
      height: 'calc(100dvh - {sizes.pageBar})',
      _panelCover: COVERING,
      _panelCoverBesideSidebar: {_sidebarOpen: COVERING}
    },
    content: {display: 'flex', flexDirection: 'column', gap: 'sidePanel.gap'},
    header: {display: 'flex', alignItems: 'center', gap: 'sidePanel.gap'},
    heading: {
      flex: '1',
      margin: '0',
      fontSize: 'sidePanelHeading',
      fontWeight: 'sidePanelHeading',
      outline: 'none',
      ...OVERLAY_FOCUS_RING
    },
    actions: {display: 'flex', flexWrap: 'wrap', gap: 'control.gap'},
    body: {display: 'flex', flexDirection: 'column', gap: 'sidePanel.gap'}
  }
});
