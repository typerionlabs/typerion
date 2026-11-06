import {defineStyles} from '@pandacss/dev';

/**
 * The one look every popover has, a menu's and any other. Looking alike is what tells a reader a tap
 * elsewhere closes it.
 */
export const POPOVER_PANEL = defineStyles({
  display: 'flex',
  flexDirection: 'column',
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'popover',
  boxShadow: 'popover',
  outline: 'none'
});
