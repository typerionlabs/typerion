import {defineSlotRecipe} from '@pandacss/dev';

/*
 * Constants.
 */

/** How full the bar is, as a percentage the component sets through `style`. */
export const METER_FILL_VAR = '--meter-fill';

/*
 * Recipes.
 */

/**
 * A labelled amount of a known whole: the label and its value on one line, a thin bar, and a muted line
 * beneath. The track is an outline around the surface, so in every scheme its edge stands 3:1 from the
 * surface and the fill 3:1 from the track's inside, which no solid track can do for both at once.
 */
export const meterRecipe = defineSlotRecipe({
  className: 'meter',
  slots: ['root', 'meter', 'head', 'label', 'value', 'track', 'fill', 'detail'],
  base: {
    root: {display: 'flex', flexDirection: 'column', gap: 'field.gap', minWidth: '0'},
    meter: {display: 'flex', flexDirection: 'column', gap: 'field.gap'},
    head: {display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 'dialog.gap'},
    label: {fontSize: 'label', fontWeight: 'settingHeading', color: 'text'},
    value: {fontSize: 'note', color: 'text', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap'},
    track: {
      display: 'block',
      boxSizing: 'content-box',
      height: 'slider.track',
      borderWidth: 'control',
      borderStyle: 'solid',
      borderColor: 'text.muted',
      borderRadius: 'pill',
      backgroundColor: 'surface',
      overflow: 'hidden',
      _highContrast: {borderColor: 'text'}
    },
    fill: {
      display: 'block',
      height: 'slider.track',
      width: `var(${METER_FILL_VAR})`,
      backgroundColor: 'accent',
      forcedColorAdjust: 'none',
      _highContrast: {backgroundColor: 'text'}
    },
    detail: {fontSize: 'hint', color: 'text.muted'}
  },
  variants: {
    tone: {
      standard: {},
      warning: {fill: {backgroundColor: 'warning', _highContrast: {backgroundColor: 'text'}}}
    }
  },
  defaultVariants: {tone: 'standard'}
});
