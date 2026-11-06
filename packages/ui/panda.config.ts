import {defineConfig, defineGlobalFontface} from '@pandacss/dev';

import {buttonRecipe} from './src/recipes/button.ts';
import {iconRecipe} from './src/recipes/icon.ts';
import {linkRecipe} from './src/recipes/link.ts';
import {menuRecipe} from './src/recipes/menu.ts';
import {nativeSelectRecipe} from './src/recipes/nativeSelect.ts';
import {textFieldRecipe} from './src/recipes/textField.ts';
import {tooltipRecipe} from './src/recipes/tooltip.ts';
import {breakpoints, NARROW_WITH_MOTION, semanticTokens, tokens} from './src/theme/tokens.ts';

/*
 * Constants.
 */

/** Where an app resolves the font files from: this package's `fonts` export. */
const FONTS_URL = '@typerionlabs/ui/fonts';

/*
 * Config.
 */

export default defineConfig({
  presets: ['@pandacss/preset-base'],
  // Namespaces every class and CSS variable, so the design system never collides with another stylesheet.
  prefix: 'ty',
  preflight: true,
  // Stories call the recipes with every variant they show, so their styles are extracted too.
  include: ['src/**/*.{ts,tsx}', '.storybook/**/*.{ts,tsx}'],
  // Tests render components to check their behavior. What they render is never the app's.
  exclude: ['src/**/*.test.{ts,tsx}'],
  outdir: 'styled-system',
  jsxFramework: 'react',
  // React Aria's props, such as a tooltip's `offset`, are its own options and never style props.
  jsxMatchTag: [{from: 'react-aria-components', ignore: true}],
  conditions: {
    extend: {
      // React Aria says a pointer hovers only for a mouse, never after a tap, and the media gate keeps a
      // device that can't hover from ever drawing it. A press shows past a hover.
      hover: {'@media (hover: hover)': {'&[data-hovered]:not([data-pressed])': '@slot'}},
      focus: '&[data-focused]',
      // React Aria rings a control only when focus came from the keyboard.
      focusVisible: '&[data-focus-visible]',
      // A native element's hover, for a control that must work before React Aria's code loads. Gated
      // the same way, so a tap never leaves it stuck on.
      nativeHover: {'@media (hover: hover)': {'&:hover': '@slot'}},
      // A mouse or a trackpad, which can drag a file onto the page, as a finger or a stylus can't.
      dropTarget: '@media (hover: hover) and (pointer: fine)',
      narrowWithMotion: NARROW_WITH_MOTION
    }
  },
  // `optional` gives a font the browser's short block period and no swap after it, so text never
  // reflows when a font lands late. With the body face preloaded, a fast connection paints in it at
  // once, and a slow one keeps the system font for that page and has the font cached for the next.
  globalFontface: defineGlobalFontface({
    'Typerion Sans': [
      computeFontFace('typerion-sans-latin-400.woff2', 400),
      computeFontFace('typerion-sans-latin-600.woff2', 600)
    ],
    Michroma: computeFontFace('michroma-latin-400.woff2', 400)
  }),
  globalCss: {
    html: {
      colorScheme: 'light dark',
      WebkitTextSizeAdjust: '100%',
      textSizeAdjust: '100%'
    },
    '.light': {colorScheme: 'light'},
    '.dark': {colorScheme: 'dark'},
    'code, pre': {fontFamily: 'code'},
    'html, body': {
      minHeight: '100svh',
      backgroundColor: 'page',
      color: 'text',
      fontFamily: 'body',
      lineHeight: 'body'
    }
  },
  theme: {
    breakpoints,
    tokens,
    semanticTokens,
    recipes: {
      button: buttonRecipe,
      icon: iconRecipe,
      link: linkRecipe,
      tooltip: tooltipRecipe
    },
    slotRecipes: {
      menu: menuRecipe,
      nativeSelect: nativeSelectRecipe,
      textField: textFieldRecipe
    }
  }
});

/*
 * Helpers.
 */

/** A face of one of this package's subset fonts, `file`, at `weight`. */
function computeFontFace(file: string, weight: 400 | 600) {
  return {
    src: `url('${FONTS_URL}/${file}') format('woff2')`,
    fontWeight: weight,
    fontStyle: 'normal',
    fontDisplay: 'optional'
  } as const;
}
