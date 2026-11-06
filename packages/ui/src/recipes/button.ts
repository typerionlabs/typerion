import {defineRecipe} from '@pandacss/dev';

/** `primary` is the one main action in its area, `secondary` is the default, and `quiet` is text alone. */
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
      quiet: {backgroundColor: 'transparent', borderColor: 'transparent'}
    },
    size: {
      sm: {height: 'control.sm', paddingInline: 'control.inline.sm', fontSize: 'control.sm'},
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
    {size: 'sm', shape: 'icon', css: {paddingInline: '0'}},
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
