import {defineSlotRecipe} from '@pandacss/dev';

import {MAX_TABS} from '#/theme/tabs.ts';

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
    {visibility: 'visible'}
  ])
);

/*
 * Recipes.
 */

/**
 * Tabs drawn over native radios, so a tab switches its panel from the server's markup on, before the
 * page's code loads, and needs no script afterward. The chosen tab's underline sits on the bar's own
 * border, so choosing a tab moves nothing.
 */
export const tabBarRecipe = defineSlotRecipe({
  className: 'tab-bar',
  jsx: ['TabBar'],
  slots: ['root', 'bar', 'tab', 'input', 'indicator', 'badge', 'problems', 'panel'],
  base: {
    // Stacked panels share their largest intrinsic height, so selection never moves the next cell.
    root: {display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', minWidth: '0'},
    bar: {
      position: 'relative',
      display: 'flex',
      flexWrap: 'wrap',
      gap: 'tab.gap',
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
      marginBlockEnd: 'calc(-1 * token(borderWidths.control))',
      fontFamily: 'body',
      fontSize: 'tab',
      color: 'text.muted',
      borderBlockEndWidth: 'underline',
      borderBlockEndStyle: 'solid',
      borderBlockEndColor: 'transparent',
      cursor: 'default',
      ':not([data-placed]) > &': {_nativeHover: {color: 'text'}},
      _hover: {color: 'text'},
      '&:has(input:checked)': {color: 'text', borderBlockEndColor: 'accent'},
      '[data-placed] &:has(input:checked)': {borderBlockEndColor: 'transparent'},
      // System tokens already supply the ink. Preserve transparent borders on unselected tabs.
      _highContrast: {forcedColorAdjust: 'none'},
      '&:has(input:focus-visible)': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.inside'
      },
      _pointerCoarse: {minHeight: 'touchTarget', minWidth: 'touchTarget'}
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
    panel: {
      display: 'flex',
      flexDirection: 'column',
      gridArea: '2 / 1',
      visibility: 'hidden',
      minWidth: '0',
      ...PANEL_RULES
    }
  }
});
