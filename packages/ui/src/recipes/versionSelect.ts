import {defineSlotRecipe} from '@pandacss/dev';

/** The list keeps its final viewport while intent-loaded versions replace its pending form. */
export const versionSelectRecipe = defineSlotRecipe({
  className: 'version-select',
  jsx: ['VersionSelect'],
  slots: ['trigger', 'popover', 'list', 'status'],
  base: {
    trigger: {
      whiteSpace: 'nowrap',
      fontVariantNumeric: 'tabular-nums'
    },
    popover: {
      width: 'menu',
      minWidth: 'none',
      height: '64',
      maxHeight: 'var(--available-height)',
      overflow: 'hidden'
    },
    list: {
      minHeight: 'none',
      overflowY: 'auto',
      overscrollBehavior: 'contain',
      flex: '1',
      '&[data-loading]': {flex: 'none'}
    },
    status: {
      flex: '1',
      minHeight: 'none',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 'control.gap',
      padding: 'popover',
      overflowY: 'auto',
      fontSize: 'hint',
      // The surface itself is the immediate acknowledgement of a press, including its pending mark.
      '& svg': {opacity: 'visible', animationDelay: 'immediate'}
    }
  }
});
