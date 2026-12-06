/*
 * Constants.
 */

/** Layers over a control's own fill. `nested` is a control inside a tinted row. */
export const TINT_PERCENT = {hover: 7, active: 12, activeHover: 18, pressed: 24, nested: 18} as const;

/** Saturated fills need wider steps than neutral surfaces to show the same state progression. */
export const FILLED_TINT_PERCENT = {hover: 15, active: 30, activeHover: 45, pressed: 60} as const;

/**
 * How much ink lifts dark inline code off the surface beneath it, as far apart as light's code well
 * sits from white.
 */
export const INLINE_CODE_TINT_PERCENT = 7;

export const HOVER_FEEDBACK = {
  bgGradient: 'hoverTint',
  _highContrast: {
    '&:not(:focus-visible, [data-focus-visible])': {
      outlineWidth: 'focusRing',
      outlineStyle: 'dotted',
      outlineColor: 'focusRing',
      outlineOffset: 'focusRing.inside'
    }
  }
} as const;

export const PRESSED_FEEDBACK = {
  bgGradient: 'pressedTint',
  color: 'text',
  _highContrast: {
    backgroundColor: 'accent',
    color: 'onAccent',
    forcedColorAdjust: 'none',
    '&:not(:focus-visible, [data-focus-visible])': {
      outlineWidth: 'focusRing',
      outlineStyle: 'solid',
      outlineColor: 'onAccent',
      outlineOffset: 'focusRing.inside'
    }
  }
} as const;

export const ACTIVE_FEEDBACK = {
  bgGradient: 'activeTint',
  color: 'text',
  _pressing: PRESSED_FEEDBACK,
  _highContrast: {
    ...PRESSED_FEEDBACK._highContrast,
    '&:not(:focus-visible, [data-focus-visible])': {
      outlineWidth: 'control',
      outlineStyle: 'solid',
      outlineColor: 'onAccent',
      outlineOffset: 'focusRing.inside'
    }
  }
} as const;

/** Forced colors replace shading with a contour that leaves the control's box unchanged. */
export const ACTIVE_HOVER_FEEDBACK = {
  bgGradient: 'activeHoverTint',
  _pressing: PRESSED_FEEDBACK,
  _highContrast: {
    '&:not(:focus-visible, [data-focus-visible])': {
      outlineWidth: 'focusRing',
      outlineStyle: 'dashed',
      outlineColor: 'focusRing',
      outlineOffset: 'focusRing.offset'
    }
  }
} as const;
