import {defineRecipe} from '@pandacss/dev';

import {TOUCH_REACH} from '#/theme/touchReach.ts';

/*
 * Constants.
 */

/**
 * An inline icon button's two faces, its outline at rest and its filled glyph while active: under a
 * hovering pointer, on keyboard focus, or while its tip is open.
 */
const REST_FACE = '& > :first-child';
const ACTIVE_FACE = '& > :nth-child(2)';
const ACTIVE_LOOK = {
  color: 'text',
  [REST_FACE]: {display: 'none'},
  [ACTIVE_FACE]: {display: 'block'}
} as const;

/*
 * Recipes.
 */

/**
 * `primary` is the one main action in its area, `secondary` is the default, and `quiet` is text alone.
 * `inline` is an icon button beside text, such as a heading's ⓘ: muted with no tint box, it turns to
 * its filled face in the text's full color while active.
 */
export const buttonRecipe = defineRecipe({
  className: 'button',
  jsx: ['Button', 'IconButton', 'ButtonLink', 'NativeButton'],
  base: {
    position: 'relative',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 'control.gap',
    flexShrink: '0',
    // A button shows it acts by its look, not by a pointer.
    cursor: 'default',
    paddingInline: 'control.inline',
    fontFamily: 'body',
    fontSize: 'control',
    fontWeight: 'control',
    lineHeight: 'control',
    color: 'text',
    whiteSpace: 'nowrap',
    textDecoration: 'none',
    backgroundColor: 'surface',
    borderWidth: 'control',
    borderStyle: 'solid',
    borderColor: 'border',
    borderRadius: 'control',
    outline: 'none',
    _hover: {bgGradient: 'hoverTint'},
    _pressed: {bgGradient: 'pressedTint'},
    _focusVisible: {
      outlineWidth: 'focusRing',
      outlineStyle: 'solid',
      outlineColor: 'focusRing',
      outlineOffset: 'focusRing.offset'
    },
    // Faded, so it reads as unavailable on a touch screen, where no hover says so.
    _disabled: {opacity: 'disabled', bgImage: 'none', _highContrast: {color: 'text.disabled'}},
    _moreContrast: {borderWidth: 'control.more'},
    // A finger's reach on a coarse pointer.
    _pointerCoarse: {minHeight: 'touchTarget'}
  },
  variants: {
    variant: {
      primary: {
        color: 'onAccent',
        backgroundColor: 'accent',
        borderColor: 'accent',
        _hover: {bgGradient: 'filledHoverTint'},
        _pressed: {bgGradient: 'filledPressedTint'}
      },
      secondary: {},
      quiet: {backgroundColor: 'transparent', borderColor: 'transparent'},
      inline: {
        color: 'text.muted',
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        [ACTIVE_FACE]: {display: 'none'},
        _hover: {bgImage: 'none', ...ACTIVE_LOOK},
        _pressed: {bgImage: 'none'},
        _focusVisible: ACTIVE_LOOK,
        '[data-open] > &': ACTIVE_LOOK
      }
    },
    size: {
      // A small button keeps its face on a touch screen and reaches a finger's size past it.
      sm: {
        height: 'control.sm',
        paddingInline: 'control.inline.sm',
        fontSize: 'control.sm',
        _pointerCoarse: {minHeight: '0', '&::after': TOUCH_REACH}
      },
      md: {height: 'control.md'}
    },
    // A native button has no React Aria to mark its states, so it takes the browser's own, the hover
    // gated to a device that hovers.
    element: {
      aria: {},
      native: {
        _nativeHover: {'&:not(:disabled)': {bgGradient: 'hoverTint'}},
        '&:active:not(:disabled)': {bgGradient: 'pressedTint'},
        '&:focus-visible': {
          outlineWidth: 'focusRing',
          outlineStyle: 'solid',
          outlineColor: 'focusRing',
          outlineOffset: 'focusRing.offset'
        }
      }
    },
    shape: {
      label: {},
      icon: {paddingInline: '0', aspectRatio: 'square', _pointerCoarse: {minWidth: 'touchTarget'}}
    }
  },
  compoundVariants: [
    {size: 'sm', shape: 'icon', css: {paddingInline: '0', _pointerCoarse: {minWidth: '0'}}},
    // An inline glyph starts where its box does, so it sits by the text as a character would, while its
    // box and focus ring reach back over the space before it, the ring a pixel clear of the text.
    {
      variant: 'inline',
      size: 'sm',
      css: {
        marginInlineStart: 'calc((token(sizes.icon.xs) - token(sizes.control.sm)) / 2)',
        outlineOffset:
          'calc(token(spacing.focusRing.field) - (token(sizes.control.sm) - token(sizes.icon.xs)) / 2)'
      }
    },
    {
      variant: 'inline',
      size: 'md',
      css: {
        marginInlineStart: 'calc((token(sizes.icon) - token(sizes.control.md)) / 2)',
        outlineOffset:
          'calc(token(spacing.focusRing.field) - (token(sizes.control.md) - token(sizes.icon)) / 2)',
        _pointerCoarse: {
          marginInlineStart: 'calc((token(sizes.icon) - token(sizes.touchTarget)) / 2)',
          outlineOffset:
            'calc(token(spacing.focusRing.field) - (token(sizes.touchTarget) - token(sizes.icon)) / 2)'
        }
      }
    },
    {
      variant: 'primary',
      element: 'native',
      css: {
        _nativeHover: {'&:not(:disabled)': {bgGradient: 'filledHoverTint'}},
        '&:active:not(:disabled)': {bgGradient: 'filledPressedTint'}
      }
    }
  ],
  defaultVariants: {variant: 'secondary', size: 'md', shape: 'label', element: 'aria'}
});
