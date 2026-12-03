import {defineSlotRecipe} from '@pandacss/dev';

/*
 * Constants.
 */

/** Shared by the select, every sizer and the shown words, so they line up in one grid cell. */
const MENU_TEXT = {
  gridArea: '1 / 1',
  paddingInlineStart: 'select.start',
  paddingInlineEnd: 'select.chevronRoom',
  borderWidth: 'control',
  fontFamily: 'body',
  fontSize: 'control.sm',
  fontWeight: 'control',
  whiteSpace: 'nowrap',
  _moreContrast: {borderWidth: 'control.more'},
  // A phone zooms the page into a menu it opens whose text is smaller than this, as into a field.
  _pointerCoarse: {fontSize: 'field'}
} as const;

/*
 * Recipes.
 */

/**
 * A menu as wide as its longest option, or filling its container. The shown words are drawn by us
 * because platforms place a select's own text where they like, some under the chevron. Hidden sizers
 * make the select as wide as its longest option.
 */
export const nativeSelectRecipe = defineSlotRecipe({
  className: 'native-select',
  jsx: ['NativeSelect'],
  slots: ['root', 'label', 'holder', 'sizer', 'select', 'shown', 'pending'],
  base: {
    root: {
      display: 'grid',
      justifyItems: 'start',
      rowGap: 'field.gap',
      minWidth: '0'
    },
    // An author control's name, in the code face, as every author control's is.
    label: {
      fontFamily: 'code',
      fontSize: 'authorControl',
      color: 'text'
    },
    // Draws the chevron, since the platform's own sits hard against the menu's edge.
    holder: {
      position: 'relative',
      display: 'inline-grid',
      gridTemplateColumns: 'minmax(0, max-content)',
      maxWidth: '100%',
      _after: {
        content: '""',
        position: 'absolute',
        top: '50%',
        insetInlineEnd: 'select.chevronInset',
        width: 'chevron',
        height: 'chevron',
        borderRightWidth: 'chevron',
        borderBottomWidth: 'chevron',
        borderStyle: 'solid',
        borderColor: 'transparent',
        borderRightColor: 'text.muted',
        borderBottomColor: 'text.muted',
        transform: 'translateY(-70%) rotate(45deg)',
        pointerEvents: 'none'
      },
      // Faded as a whole, words and chevron, so it reads as unavailable on a touch screen.
      _disabled: {opacity: 'disabled'},
      '&[data-pending]': {opacity: 'disabled', cursor: 'progress'},
      '&[data-pending]::after': {visibility: 'hidden'}
    },
    sizer: {
      ...MENU_TEXT,
      height: '0',
      overflow: 'hidden',
      visibility: 'hidden',
      borderStyle: 'solid',
      borderColor: 'transparent'
    },
    select: {
      ...MENU_TEXT,
      appearance: 'none',
      width: '100%',
      minWidth: '0',
      height: 'control.sm',
      lineHeight: 'control',
      // The platform's own words stay unseen under the ones the menu draws over them. Some engines, as
      // Samsung's, paint a menu's text by its fill rather than its color, so both are clear.
      color: 'transparent',
      WebkitTextFillColor: 'transparent',
      textShadow: 'none',
      backgroundColor: 'surface',
      borderStyle: 'solid',
      borderColor: 'border',
      borderRadius: 'control',
      cursor: 'default',
      outline: 'none',
      _nativeHover: {bgGradient: 'hoverTint'},
      // A native menu has no React Aria to mark its focus, so the browser's own keyboard heuristic rings
      // it.
      '&:focus-visible': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.offset'
      },
      _pointerCoarse: {...MENU_TEXT._pointerCoarse, minHeight: 'touchTarget'},
      // A picker that draws each option in the menu's own colors shows its full words.
      '& option': {color: 'text', WebkitTextFillColor: 'text', backgroundColor: 'surface'}
    },
    shown: {
      ...MENU_TEXT,
      alignSelf: 'center',
      minWidth: '0',
      borderStyle: 'solid',
      borderColor: 'transparent',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      color: 'text',
      pointerEvents: 'none',
      _disabled: {_highContrast: {color: 'text.disabled'}}
    },
    pending: {
      position: 'absolute',
      insetInlineEnd: 'select.chevronInset',
      top: '50%',
      transform: 'translateY(-50%)',
      display: 'grid',
      placeItems: 'center',
      width: 'icon.text',
      height: 'icon.text',
      pointerEvents: 'none'
    }
  },
  variants: {
    // `fill` takes the width its container gives, as an author's control fills its column.
    sizing: {
      content: {},
      selected: {
        holder: {flexShrink: '0', minHeight: 'control.sm', _pointerCoarse: {minHeight: 'touchTarget'}},
        shown: {position: 'relative', fontVariantNumeric: 'tabular-nums', textAlign: 'end'},
        select: {
          position: 'absolute',
          inset: '0',
          height: '100%',
          fontVariantNumeric: 'tabular-nums',
          '&:open': {bgGradient: 'activeTint'}
        }
      },
      fill: {
        holder: {display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)'},
        // As tall as a text field, so it shares its neighbours' edges.
        select: {height: 'field'}
      }
    }
  },
  defaultVariants: {sizing: 'content'},
  // Its components pick the width at run time, which static extraction can't see.
  staticCss: ['*']
});
