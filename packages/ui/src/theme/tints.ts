import type {ColorScheme, PaletteRole} from '#/palette.ts';

/*
 * Constants.
 */

/**
 * How far a control's states tint its fill toward the text's
 * ink, in percent. `nested` is a control inside a tinted row.
 */
export const TINT_PERCENT = {hover: 7, pressed: 12, activeHover: 18, nested: 18} as const;

/** Further than `TINT_PERCENT`, since a strong fill hides a faint tint. */
export const FILLED_TINT_PERCENT = {
  hover: 15,
  pressed: 20,
  activeHover: {light: {normal: 26, more: 30}, dark: {normal: 25, more: 25}}
} as const;

/** Black ink keeps dark filled active-hover controls past AA, including the danger fill. */
export const FILLED_ACTIVE_DARK_INK = '#000000';

/** Forced colors replace shading with a contour that leaves the control's box unchanged. */
export const ACTIVE_HOVER_FEEDBACK = {
  bgGradient: 'activeHoverTint',
  _highContrast: {
    '&:not(:focus-visible, [data-focus-visible])': {
      outlineWidth: 'focusRing',
      outlineStyle: 'dashed',
      outlineColor: 'focusRing',
      outlineOffset: 'focusRing.offset'
    }
  }
} as const;

/**
 * Each scheme's darker ink, since lightening the light
 * accent breaks 4.5:1 and the dark one is already light.
 */
export const FILLED_SHADE: Readonly<Record<ColorScheme, PaletteRole>> = {light: 'text', dark: 'page'};
