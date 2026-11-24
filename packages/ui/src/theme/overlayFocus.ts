import {defineStyles} from '@pandacss/dev';

/** An inset ring stays visible when a focused overlay root or heading clips its contents. */
export const OVERLAY_FOCUS_RING = defineStyles({
  _focusVisible: {
    outlineWidth: 'focusRing',
    outlineStyle: 'solid',
    outlineColor: 'focusRing',
    outlineOffset: 'focusRing.inside'
  }
});
