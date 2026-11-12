import {defineSlotRecipe} from '@pandacss/dev';

/*
 * Recipes.
 */

/**
 * A panel beside the page, flush with the window's right edge and as tall as the window less the page's
 * bar, with a line and no shadow. It pushes the page's column over rather than covering it, so nothing a
 * person reads or presses sits under it, and the column's cells stack where it leaves them too little
 * room. Below `panelSheet` the component draws a sheet instead.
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
      height: 'calc(100dvh - {sizes.pageBar})'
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
