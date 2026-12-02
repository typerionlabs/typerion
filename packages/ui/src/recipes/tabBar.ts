import {defineSlotRecipe} from '@pandacss/dev';

import {MAX_TABS} from '#/theme/tabs.ts';
import {TOUCH_REACH} from '#/theme/touchReach.ts';

/*
 * Constants.
 */

/**
 * Reveals the panel in the same place as the checked tab, counting the bar as the group's first child.
 * Built from positions, not values, so the stylesheet is the same for every bar.
 */
const PANEL_RULES = Object.fromEntries(
  Array.from({length: MAX_TABS}, (_, index) => [
    `:has(> :first-child > label:nth-child(${index + 1}) > input:checked) > &:nth-child(${index + 2})`,
    {display: 'flex'}
  ])
);

const HOVER_FEEDBACK = {
  color: 'text',
  bgGradient: 'hoverTint',
  _highContrast: {
    '&:not(:has(input:focus-visible)):not([data-focus-visible])': {
      outlineWidth: 'control',
      outlineStyle: 'dotted',
      outlineColor: 'text.muted',
      outlineOffset: 'focusRing.inside'
    }
  }
} as const;

/*
 * Recipes.
 */

/**
 * Tabs drawn over native radios, so a tab switches its panel from the server's markup on, before the
 * page's code loads, and needs no script afterward. The chosen tab's underline sits on the bar's own
 * border, so the selection mark takes no layout space.
 */
export const tabBarRecipe = defineSlotRecipe({
  className: 'tab-bar',
  jsx: ['TabBar', 'TabNavigation'],
  slots: ['root', 'bar', 'tab', 'input', 'indicator', 'badge', 'problems', 'panel'],
  base: {
    root: {position: 'relative', display: 'flex', flexDirection: 'column', minWidth: '0'},
    bar: {
      display: 'flex',
      flexWrap: 'wrap',
      rowGap: 'tab.gap',
      borderBlockEndWidth: 'control',
      borderBlockEndStyle: 'solid',
      borderBlockEndColor: 'border'
    },
    tab: {
      position: 'relative',
      display: 'inline-flex',
      alignItems: 'center',
      gap: 'tab.badgeGap',
      paddingBlock: 'tab.block',
      paddingInline: 'tab.inline',
      // Each neighbour owns half the former gap, keeping every label at its original position.
      '&:not(:first-of-type)': {
        paddingInlineStart: 'calc(token(spacing.tab.inline) + token(spacing.tab.gap) / 2)'
      },
      '&:not(:last-of-type)': {
        paddingInlineEnd: 'calc(token(spacing.tab.inline) + token(spacing.tab.gap) / 2)'
      },
      marginBlockEnd: 'calc(-1 * token(borderWidths.control))',
      fontFamily: 'body',
      fontSize: 'tab',
      color: 'text.muted',
      borderBlockEndWidth: 'underline',
      borderBlockEndStyle: 'solid',
      borderBlockEndColor: 'transparent',
      cursor: 'default',
      borderRadius: 'control',
      '&[href]': {textDecoration: 'none'},
      '&:not(:has(input:checked)):not([aria-current="page"])': {
        ':not([data-placed]) > &': {_nativeHover: HOVER_FEEDBACK},
        _hover: HOVER_FEEDBACK
      },
      '&:is(:has(input:checked), [aria-current="page"])': {
        color: 'text',
        borderBlockEndColor: 'accent',
        borderEndStartRadius: '0',
        borderEndEndRadius: '0'
      },
      '[data-placed] &:is(:has(input:checked), [aria-current="page"])': {borderBlockEndColor: 'transparent'},
      // System tokens already supply the ink. Preserve transparent borders on unselected tabs.
      _highContrast: {forcedColorAdjust: 'none'},
      '&:is(:has(input:focus-visible), [data-focus-visible])': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.inside'
      },
      _pointerCoarse: {
        minHeight: 'touchTarget',
        '&::after': TOUCH_REACH,
        // Short outer tabs extend away from their neighbours now that the slots meet.
        '&:first-of-type::after': {
          insetInlineStart: 'auto',
          insetInlineEnd: '0',
          width: 'pct100',
          minWidth: 'touchTarget'
        },
        '&:last-of-type::after': {
          insetInlineStart: '0',
          insetInlineEnd: 'auto',
          width: 'pct100',
          minWidth: 'touchTarget'
        },
        '& > span[id]': {position: 'relative', zIndex: 'lifted'}
      }
    },
    // Out of sight but focusable and keyboard operable, while its label is what people see and tap.
    input: {
      position: 'absolute',
      width: 'px',
      height: 'px',
      margin: '0',
      opacity: '0',
      pointerEvents: 'none'
    },
    indicator: {
      position: 'absolute',
      top: '0',
      left: '0',
      width: 'var(--tab-width)',
      height: 'var(--tab-height)',
      transform: 'translate(var(--tab-left), var(--tab-top))',
      borderBlockEndWidth: 'underline',
      borderBlockEndStyle: 'solid',
      borderBlockEndColor: 'accent',
      pointerEvents: 'none',
      visibility: 'hidden',
      '[data-placed] > &': {visibility: 'visible'},
      _highContrast: {forcedColorAdjust: 'none'},
      '&[data-slide]': {
        transitionProperty: 'transform, width, height',
        transitionDuration: 'short',
        transitionTimingFunction: 'out',
        _motionReduce: {transitionProperty: 'none'}
      }
    },
    badge: {
      minWidth: 'tab.badge',
      paddingInline: 'tab.badgeInline',
      fontSize: 'tab',
      lineHeight: 'tip',
      textAlign: 'center',
      color: 'page',
      backgroundColor: 'danger',
      borderRadius: 'pill'
    },
    problems: {srOnly: true},
    panel: {display: 'none', flexDirection: 'column', minWidth: '0', ...PANEL_RULES}
  }
});
