/** A slider thumb's width in rem, which a two-thumbed slider's drag reads to place its thumbs. */
export const SLIDER_THUMB_REM = 1.1;

/**
 * What a slider sets per instance: where its default and its thumbs sit along the track, from 0 at the
 * left end to 1 at the right, and the halo its thumb draws for its state.
 */
export const SLIDER_VARS = {
  defaultAt: '--ty-slider-default-at',
  lowAt: '--ty-slider-low-at',
  highAt: '--ty-slider-high-at',
  halo: '--ty-slider-halo'
} as const;

/**
 * How many characters a typed value's box shows at rest, which its dotted line spans, and how many the
 * widest value it can hold has, which its width fits.
 */
export const VALUE_BOX_VARS = {shown: '--ty-value-shown', widest: '--ty-value-widest'} as const;

/** A series' color, beside a pill's words. */
export const SWATCH_COLOR_VAR = '--ty-swatch-color';

/** How full a meter's bar is, as a percentage. */
export const METER_FILL_VAR = '--ty-meter-fill';
