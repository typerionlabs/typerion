import {defineSlotRecipe} from '@pandacss/dev';

/*
 * Constants.
 */

/** Over the notebook and under the page's bar, which stays the page's whole width. */
const LAID_OVER = {
  position: 'fixed',
  insetBlockStart: '{sizes.pageBar}',
  insetBlockEnd: '0',
  insetInlineEnd: '0',
  height: 'auto'
} as const;

/** In the page's row, beside its column, which it pushes over. */
const DOCKED = {position: 'static', height: 'calc(100dvh - {sizes.pageBar})'} as const;

/*
 * Recipes.
 */

/**
 * A panel beside the page, flush with the window's right edge and as tall as the window less the page's
 * bar, with a line and no shadow. It docks where the window keeps a split page beside it, and lays over
 * the page where it doesn't. Below `panelSheet` the component draws a sheet instead.
 */
export const sidePanelRecipe = defineSlotRecipe({
  className: 'sidePanel',
  slots: ['slot', 'panel', 'content', 'header', 'heading', 'body'],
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
      ...LAID_OVER,
      panelBeside: DOCKED,
      _sidebarOpen: {panelBesideToPanelBesideSidebar: LAID_OVER}
    },
    content: {display: 'flex', flexDirection: 'column', gap: 'sidePanel.gap'},
    header: {display: 'flex', alignItems: 'center', gap: 'sidePanel.gap'},
    heading: {
      flex: '1',
      margin: '0',
      fontSize: 'sidePanelHeading',
      fontWeight: 'sidePanelHeading',
      outline: 'none'
    },
    body: {display: 'flex', flexDirection: 'column', gap: 'sidePanel.gap'}
  }
});
