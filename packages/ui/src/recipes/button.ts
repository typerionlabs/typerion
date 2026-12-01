import {defineRecipe} from '@pandacss/dev';

import {ACTIVE_FEEDBACK, ACTIVE_HOVER_FEEDBACK, HOVER_FEEDBACK, PRESSED_FEEDBACK} from '#/theme/tints.ts';
import {TOUCH_REACH} from '#/theme/touchReach.ts';

/*
 * Constants.
 */

/**
 * An information tip's outline at rest and filled glyph under a hovering pointer, on keyboard focus,
 * or while its tip is open.
 */
const REST_FACE = '& > :first-child';
const ACTIVE_FACE = '& > :nth-child(2)';
const ACTIVE_LOOK = {
  color: 'text',
  [REST_FACE]: {display: 'none'},
  [ACTIVE_FACE]: {display: 'block'}
} as const;

const ACTIVE_BACKGROUND = ACTIVE_FEEDBACK;
const FILLED_HOVER_FEEDBACK = {
  ...HOVER_FEEDBACK,
  bgGradient: 'filledHoverTint',
  _highContrast: {
    ...HOVER_FEEDBACK._highContrast,
    '&:not(:focus-visible, [data-focus-visible])': {
      ...HOVER_FEEDBACK._highContrast['&:not(:focus-visible, [data-focus-visible])'],
      outlineColor: 'onAccent'
    }
  }
} as const;
const FILLED_ACTIVE_BACKGROUND = {
  ...ACTIVE_FEEDBACK,
  bgGradient: 'filledActiveTint',
  color: 'onAccent'
} as const;
const FILLED_PRESSED_FEEDBACK = {
  ...PRESSED_FEEDBACK,
  bgGradient: 'filledPressedTint',
  color: 'onAccent'
} as const;
const INLINE_PRESSED_BACKGROUND = {bgImage: 'none'} as const;
const TEXT_ACTION_FEEDBACK = {bgImage: 'none', textDecorationStyle: 'solid'} as const;

/**
 * A filled button gives up its fill while disabled and takes a secondary button's roles, so it reads as
 * unavailable by itself in every scheme. A faded accent over a dark surface still reads as pressable.
 * A pending button, which React Aria also marks disabled, keeps its fill, since it is working.
 */
const DISABLED_FILL = {
  '&:not([data-pending])': {
    _disabled: {
      backgroundColor: 'surface',
      borderColor: 'border',
      color: 'text',
      _highContrast: {color: 'text.disabled'}
    }
  }
} as const;

/** An insert button's look while it acts: its text and edge in the accent. */
const INSERT_ACTIVE = {color: 'accent', borderColor: 'accent'} as const;

/** A menu or popover opened over the page, unlike a disclosure, which shows its content in place. */
const OPENS_POPUP = '&[aria-haspopup]:not([aria-haspopup="false"])';

const NATIVE_HOVER_AVAILABLE = '&:not(:active, :disabled, [aria-pressed=true], [data-selected])';

/** A disclosure that shows its content, or whose content holds a setting. */
const DISCLOSURE_ACTIVE = '&:is([aria-expanded="true"], [data-set])';

/*
 * Recipes.
 */

/**
 * `primary` is the one main action in its area, `secondary` is the default, and `quiet` is text alone.
 * `insert` adds something at its place, such as a cell: muted with a dashed edge on the page's own
 * background, so it reads as a place to add rather than an action of the page. `chip` is a chip that
 * opens something, drawn as the chip recipe draws a plain one. `text` is words that act within a line of
 * other words, such as a status that goes to what it names: in the line's own type and color, with a
 * dotted underline that turns solid while active.
 * `infoTip` is an information control beside text, muted with no tint box. It turns to its filled face
 * in the text's full color while active.
 */
export const buttonRecipe = defineRecipe({
  className: 'button',
  jsx: [
    'Button',
    'IconButton',
    'IconButtonFace',
    'ButtonLink',
    'NativeButton',
    'NativeIconButton',
    'NativeIconButtonFace',
    'ScriptIconButton',
    'IconButtonStandIn'
  ],
  base: {
    position: 'relative',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 'control.gap',
    flexShrink: '0',
    // A button shows it acts by its look, not by a pointer.
    cursor: 'default',
    // A button-styled anchor still signals that it follows an address.
    '&:where(a[href]:not([data-disabled]))': {cursor: 'pointer'},
    paddingInline: 'control.inline',
    fontFamily: 'body',
    fontSize: 'control',
    fontWeight: 'control',
    lineHeight: 'control',
    color: 'text',
    // A label longer than its container wraps inside it, between words, so no button runs past its row.
    maxWidth: 'pct100',
    overflowWrap: 'break-word',
    textDecoration: 'none',
    backgroundColor: 'surface',
    borderWidth: 'control',
    borderStyle: 'solid',
    borderColor: 'border',
    borderRadius: 'control',
    outline: 'none',
    _hover: HOVER_FEEDBACK,
    _pressed: heldFeedback(ACTIVE_BACKGROUND, PRESSED_FEEDBACK),
    _pressing: PRESSED_FEEDBACK,
    _selected: heldFeedback(ACTIVE_BACKGROUND, PRESSED_FEEDBACK),
    _expanded: expandedFeedback(ACTIVE_BACKGROUND, PRESSED_FEEDBACK),
    _activeHover: ACTIVE_HOVER_FEEDBACK,
    _focusVisible: {
      outlineWidth: 'focusRing',
      outlineStyle: 'solid',
      outlineColor: 'focusRing',
      outlineOffset: 'focusRing.offset'
    },
    // Faded, so it reads as unavailable on a touch screen, where no hover says so.
    _disabled: {opacity: 'disabled', bgImage: 'none', _highContrast: {color: 'text.disabled'}},
    // Still working on its last press, so the pointer says to wait rather than that nothing would happen.
    '&[data-pending]': {cursor: 'progress', opacity: 'disabled'},
    // The pending veil leaves the label's flex items in the button's own row.
    '& > [data-button-content]': {display: 'contents'},
    '& [data-button-label]': {
      display: 'inline-flex',
      // A block text button keeps the line's height instead of adding an inline baseline gap.
      verticalAlign: 'top',
      alignItems: 'center',
      justifyContent: 'inherit',
      gap: 'inherit',
      minWidth: 'none',
      '&[aria-hidden=true]': {visibility: 'hidden'}
    },
    '& > [data-button-labels]': {
      display: 'grid',
      minWidth: 'none',
      gap: 'inherit',
      '& > [data-button-label]': {gridArea: '1 / 1'}
    },
    '&[data-pending] > :is([data-button-content], [data-button-labels], svg), &[data-pending] > [data-button-content] > *':
      {
        animation: 'ty-disappear token(durations.0) linear token(durations.appearDelay) forwards'
      },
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
        // Forced colors draw a canvas-colored plate behind text, which hides a filled button's label in
        // the system's text-on-highlight color. Its colors are system colors there already.
        _highContrast: {forcedColorAdjust: 'none'},
        _hover: FILLED_HOVER_FEEDBACK,
        _pressed: heldFeedback(FILLED_ACTIVE_BACKGROUND, FILLED_PRESSED_FEEDBACK),
        _pressing: FILLED_PRESSED_FEEDBACK,
        _selected: heldFeedback(FILLED_ACTIVE_BACKGROUND, FILLED_PRESSED_FEEDBACK),
        _expanded: expandedFeedback(FILLED_ACTIVE_BACKGROUND, FILLED_PRESSED_FEEDBACK),
        _activeHover: {
          ...ACTIVE_HOVER_FEEDBACK,
          bgGradient: 'filledActiveHoverTint',
          _pressing: FILLED_PRESSED_FEEDBACK
        },
        ...DISABLED_FILL
      },
      secondary: {},
      quiet: {backgroundColor: 'transparent', borderColor: 'transparent'},
      insert: {
        color: 'text.muted',
        backgroundColor: 'page',
        borderStyle: 'dashed',
        _hover: {bgImage: 'none', ...INSERT_ACTIVE},
        _pressed: {bgGradient: 'pressedTint', ...INSERT_ACTIVE},
        _pressing: {bgGradient: 'pressedTint', color: 'text', borderColor: 'accent'},
        // Its menu open, the edge goes solid as well, as an open menu's trigger stays marked.
        _expanded: {[OPENS_POPUP]: {...INSERT_ACTIVE, borderStyle: 'solid', _hover: INSERT_ACTIVE}}
      },
      // Its look is a compound below, since it overrides what every size sets.
      chip: {},
      text: {},
      disclosureRow: {},
      infoTip: {
        color: 'text.muted',
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        [ACTIVE_FACE]: {display: 'none'},
        _hover: {bgImage: 'none', ...ACTIVE_LOOK},
        _pressed: heldFeedback(INLINE_PRESSED_BACKGROUND, INLINE_PRESSED_BACKGROUND),
        _selected: heldFeedback({...INLINE_PRESSED_BACKGROUND, ...ACTIVE_LOOK}, INLINE_PRESSED_BACKGROUND),
        _expanded: expandedFeedback(INLINE_PRESSED_BACKGROUND, INLINE_PRESSED_BACKGROUND),
        _focusVisible: ACTIVE_LOOK,
        '[data-open] > &': ACTIVE_LOOK
      },
      // A disclosure's glyph alone: muted at rest, in the accent while what it shows is open or holds a
      // setting. Not the pressed fill, which marks only what opens over the page.
      disclosure: {
        color: 'text.muted',
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        [DISCLOSURE_ACTIVE]: {color: 'accent'}
      }
    },
    size: {
      // A small button keeps its face on a touch screen and reaches a finger's size past it.
      sm: {
        minHeight: 'control.sm',
        paddingBlock: 'control.block.sm',
        paddingInline: 'control.inline.sm',
        fontSize: 'control.sm',
        _pointerCoarse: {minHeight: 'control.sm', '&::after': TOUCH_REACH}
      },
      md: {minHeight: 'control.md', paddingBlock: 'control.block', _pointerCoarse: {minHeight: 'touchTarget'}}
    },
    // A native button has no React Aria to mark its states, so it takes the browser's own, the hover
    // gated to a device that hovers.
    element: {
      aria: {},
      native: {
        _nativeHover: {[NATIVE_HOVER_AVAILABLE]: HOVER_FEEDBACK},
        '&:active:not(:disabled)': PRESSED_FEEDBACK,
        // The native input owns keyboard focus while its label supplies the visible ring.
        '&:focus-visible, &:has(> input:focus-visible)': {
          outlineWidth: 'focusRing',
          outlineStyle: 'solid',
          outlineColor: 'focusRing',
          outlineOffset: 'focusRing.offset'
        }
      }
    },
    shape: {
      label: {},
      icon: {
        paddingInline: '0',
        paddingBlock: '0',
        aspectRatio: 'square',
        _pointerCoarse: {minWidth: 'touchTarget'}
      }
    },
    // A label that must stay on one line, such as a title or a column's name, ends in an ellipsis
    // rather than wrap. The text it cuts sits in its own element, since an ellipsis needs a box of text.
    labelOverflow: {
      wraps: {},
      truncates: {
        // Centered by auto margins on the row's ends, which share the room while the label fits and fall
        // to nothing once it overflows, so a clip falls on the label's end and never on its first
        // letters. `justify-content` would center an overflow too, and clip both ends.
        justifyContent: 'flex-start',
        '& > :first-child': {marginInlineStart: 'auto'},
        '& > :last-child': {marginInlineEnd: 'auto'},
        // Gives way in a row, as the base's `flexShrink` doesn't, so the ellipsis can show.
        flexShrink: '1',
        minWidth: '0',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        // Clip only across the row, so the control's tight leading never cuts accented letters or descenders.
        '& > :not(svg), & [data-button-label] > :not(svg), & [data-button-content] > :not(svg)': {
          minWidth: '0',
          overflowX: 'clip',
          overflowY: 'visible',
          textOverflow: 'ellipsis'
        }
      }
    },
    // `danger` is for an action that destroys, such as a delete a confirmation asks about.
    tone: {
      default: {},
      danger: {color: 'danger', borderColor: 'danger'}
    }
  },
  compoundVariants: [
    // A square icon button keeps its fixed size, which a label's minimum height alone wouldn't pin.
    {
      size: 'sm',
      shape: 'icon',
      css: {height: 'control.sm', paddingInline: '0', _pointerCoarse: {minWidth: '0'}}
    },
    {size: 'md', shape: 'icon', css: {height: 'control.md'}},
    // An inline glyph starts where its box does, so it sits by the text as a character would, while its
    // box and focus ring reach back over the space before it, the ring a pixel clear of the text.
    {
      variant: 'infoTip',
      size: 'sm',
      css: {
        marginInlineStart: 'calc((token(sizes.icon.xs) - token(sizes.control.sm)) / 2)',
        outlineOffset:
          'calc(token(spacing.focusRing.field) - (token(sizes.control.sm) - token(sizes.icon.xs)) / 2)'
      }
    },
    {
      variant: 'infoTip',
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
        _nativeHover: {[NATIVE_HOVER_AVAILABLE]: FILLED_HOVER_FEEDBACK},
        '&:active:not(:disabled)': FILLED_PRESSED_FEEDBACK
      }
    },
    {
      variant: 'text',
      element: 'native',
      css: {
        _nativeHover: {[NATIVE_HOVER_AVAILABLE]: TEXT_ACTION_FEEDBACK},
        '&:active:not(:disabled)': TEXT_ACTION_FEEDBACK
      }
    },
    {
      variant: 'primary',
      tone: 'danger',
      css: {color: 'onAccent', backgroundColor: 'danger', ...DISABLED_FILL}
    },
    {variant: 'quiet', tone: 'danger', css: {borderColor: 'transparent'}},
    {
      variant: 'disclosureRow',
      // Bleed into the column's gutter so the contents keep the prose's alignment.
      css: {
        display: 'flex',
        justifyContent: 'flex-start',
        fontWeight: 'sectionHeading',
        width: 'calc(100% + token(spacing.row.inline) * 2)',
        maxWidth: 'initial',
        marginInline: '-row.inline',
        paddingInline: 'row.inline',
        borderWidth: '0',
        borderRadius: 'row',
        backgroundColor: 'transparent',
        _moreContrast: {borderWidth: '0'}
      }
    },
    {
      variant: 'text',
      // The line's own box and type at any size, so pressable words take no more room than plain ones.
      css: {
        minHeight: '0',
        paddingBlock: '0',
        paddingInline: '0',
        borderWidth: '0',
        borderRadius: 'row',
        backgroundColor: 'transparent',
        font: 'inherit',
        color: 'inherit',
        textDecorationLine: 'underline',
        textDecorationStyle: 'dotted',
        textUnderlineOffset: '{spacing.underlineOffset}',
        _hover: TEXT_ACTION_FEEDBACK,
        _pressed: TEXT_ACTION_FEEDBACK,
        _focusVisible: {textDecorationStyle: 'solid'},
        // Words keep their size on a touch screen and reach a finger's size past it.
        _pointerCoarse: {minHeight: '0', '&::after': TOUCH_REACH}
      }
    },
    {
      variant: 'chip',
      // The chip recipe's box and type, at any size, with no edge until forced colors needs one.
      css: {
        minHeight: '0',
        paddingBlock: 'chip.block',
        paddingInline: 'chip.inline',
        borderRadius: 'chip',
        borderColor: 'transparent',
        borderWidth: '0',
        backgroundColor: 'code.bg',
        fontSize: 'chip',
        fontWeight: 'chip',
        lineHeight: 'chip',
        color: 'text.muted',
        whiteSpace: 'nowrap',
        _hover: {bgImage: 'none', color: 'text'},
        _highContrast: {borderWidth: 'control', borderStyle: 'solid', borderColor: 'border'},
        // A chip keeps its face on a touch screen and reaches a finger's size past it.
        _pointerCoarse: {minHeight: '0', '&::after': TOUCH_REACH}
      }
    }
  ],
  defaultVariants: {
    variant: 'secondary',
    size: 'md',
    shape: 'label',
    element: 'aria',
    tone: 'default',
    labelOverflow: 'wraps'
  }
});

/*
 * Helpers.
 */

/** Expansion owns the active fill even when an overlay opens without a press responder. */
function expandedFeedback<
  T extends {bgGradient: string} | {bgImage: 'none'},
  P extends {bgGradient: string} | {bgImage: 'none'}
>(background: T, pressed: P) {
  return {[OPENS_POPUP]: heldFeedback(background, pressed)};
}

/** A toggled control keeps its active fill away from the pointer. */
function heldFeedback<
  T extends {bgGradient: string} | {bgImage: 'none'},
  P extends {bgGradient: string} | {bgImage: 'none'}
>(background: T, pressed: P) {
  return {...background, _pressing: pressed};
}
