import {defineStyles} from '@pandacss/dev';

/** Safari on a phone zooms the page into a focused field whose text is under 16px. */
export const FIELD_COARSE = defineStyles({fontSize: 'field'});

/**
 * The one look of a box that takes typing. It rings on any
 * focus, since a pointer landing in it means typing is next.
 */
export const FIELD_BOX = defineStyles({
  fontFamily: 'body',
  color: 'text',
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'control',
  outline: 'none',
  _focus: {
    outlineWidth: 'focusRing',
    outlineStyle: 'solid',
    outlineColor: 'focusRing',
    outlineOffset: 'focusRing.field'
  },
  // React Aria marks a field invalid once its problem shows, never for an empty required field the
  // reader hasn't reached yet, as the native `:invalid` would.
  '&[data-invalid]': {borderColor: 'danger'},
  // Faded, so it reads as unavailable on a touch screen, where no hover says so.
  _disabled: {opacity: 'disabled'},
  _moreContrast: {borderWidth: 'control.more'},
  // A field that sets its own coarse-pointer look spreads `FIELD_COARSE` into it.
  _pointerCoarse: FIELD_COARSE
});
