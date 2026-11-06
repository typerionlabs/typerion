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
    {display: 'flex'}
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
  slots: ['root', 'bar', 'tab', 'input', 'badge', 'problems', 'panel'],
  base: {
    root: {display: 'flex', flexDirection: 'column', minWidth: '0'},
    bar: {
      display: 'flex',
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
      _nativeHover: {color: 'text'},
      '&:has(input:checked)': {color: 'text', borderBlockEndColor: 'accent'},
      '&:has(input:focus-visible)': {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.inside'
      },
      _pointerCoarse: {minHeight: 'touchTarget'}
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
