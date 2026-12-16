import {defineConfig} from '@pandacss/dev';

import {breakpoints} from './src/breakpoints.ts';
import {brandMarkRecipe} from './src/recipes/brandMark.ts';
import {buttonRecipe} from './src/recipes/button.ts';
import {cardRecipe} from './src/recipes/card.ts';
import {cardGridRecipe} from './src/recipes/cardGrid.ts';
import {checkboxRecipe} from './src/recipes/checkbox.ts';
import {chipRecipe} from './src/recipes/chip.ts';
import {choicePillsRecipe} from './src/recipes/choicePills.ts';
import {colorPickerRecipe} from './src/recipes/colorPicker.ts';
import {controlGridRecipe} from './src/recipes/controlGrid.ts';
import {controlHeadRecipe} from './src/recipes/controlHead.ts';
import {copyBlockRecipe} from './src/recipes/copyBlock.ts';
import {datePickerRecipe} from './src/recipes/datePicker.ts';
import {dialogRecipe} from './src/recipes/dialog.ts';
import {fileFieldRecipe} from './src/recipes/fileField.ts';
import {iconRecipe} from './src/recipes/icon.ts';
import {inlineCodeRecipe} from './src/recipes/inlineCode.ts';
import {inlineSeparatorRecipe} from './src/recipes/inlineSeparator.ts';
import {linkRecipe} from './src/recipes/link.ts';
import {menuRecipe} from './src/recipes/menu.ts';
import {meterRecipe} from './src/recipes/meter.ts';
import {nativeSelectRecipe} from './src/recipes/nativeSelect.ts';
import {noticeRecipe} from './src/recipes/notice.ts';
import {numberFieldRecipe} from './src/recipes/numberField.ts';
import {pageBodyRecipe} from './src/recipes/pageBody.ts';
import {popoverRecipe} from './src/recipes/popover.ts';
import {radioGroupRecipe} from './src/recipes/radioGroup.ts';
import {resizeHandleRecipe} from './src/recipes/resizeHandle.ts';
import {searchFieldRecipe} from './src/recipes/searchField.ts';
import {sectionNavigationRecipe} from './src/recipes/sectionNavigation.ts';
import {segmentedControlRecipe} from './src/recipes/segmentedControl.ts';
import {sheetRecipe} from './src/recipes/sheet.ts';
import {sidePanelRecipe} from './src/recipes/sidePanel.ts';
import {skeletonRecipe} from './src/recipes/skeleton.ts';
import {sliderRecipe} from './src/recipes/slider.ts';
import {spinnerRecipe} from './src/recipes/spinner.ts';
import {statusDotRecipe} from './src/recipes/statusDot.ts';
import {stepsRecipe} from './src/recipes/steps.ts';
import {sweepLineRecipe} from './src/recipes/sweepLine.ts';
import {switchControlRecipe} from './src/recipes/switchControl.ts';
import {tabBarRecipe} from './src/recipes/tabBar.ts';
import {taggedWordmarkRecipe} from './src/recipes/taggedWordmark.ts';
import {textFieldRecipe} from './src/recipes/textField.ts';
import {themeToggleRecipe} from './src/recipes/themeToggle.ts';
import {tooltipRecipe} from './src/recipes/tooltip.ts';
import {valueTreeRecipe} from './src/recipes/valueTree.ts';
import {versionSelectRecipe} from './src/recipes/versionSelect.ts';
import {wordmarkRecipe} from './src/recipes/wordmark.ts';
import {FONT_FACES} from './src/theme/fontFaces.ts';
import {
  containerNames,
  containers,
  keyframes,
  NARROW_WITH_MOTION,
  semanticTokens,
  themes,
  tokens
} from './src/theme/tokens.ts';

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
      // Restored popup-trigger focus follows React Aria's modality. Early controls keep native rings.
      focusVisible:
        '&:is([data-rac][aria-haspopup][data-focus-visible], :not([data-rac][aria-haspopup]):focus-visible, [data-focus-visible]:not(:focus), [data-early-press]:focus-visible)',
      // A native element's hover, for a control that must work before React Aria's code loads. Gated
      // the same way, so a tap never leaves it stuck on.
      nativeHover: {'@media (hover: hover)': {'&:hover': '@slot'}},
      // React Aria can hold `data-pressed` while an overlay is open. Native activation ends on release.
      pressing: '&:active:not(:disabled, [data-disabled], [aria-disabled="true"])',
      activeHover: {
        '@media (hover: hover)': {
          '&:is([aria-pressed="true"], [data-selected], [aria-expanded="true"][aria-haspopup]:not([aria-haspopup="false"])):is([data-hovered], [data-native-control]:hover):not(:disabled, [data-disabled]):not([aria-disabled="true"])':
            '@slot'
        }
      },
      // A mouse or a trackpad, which can drag a file onto the page, as a finger or a stylus can't.
      dropTarget: '@media (hover: hover) and (pointer: fine)',
      narrowWithMotion: NARROW_WITH_MOTION,
      // The notebooks sidebar open as a column beside the page. The page's shell marks it by setting
      // `data-sidebar="open"` on the root element, and ui reads that attribute as part of its contract.
      sidebarOpen: ':root[data-sidebar="open"] &',
      panelCover: `@media (width >= ${breakpoints.panelSheet}) and (width < ${breakpoints.panelCover})`,
      panelCoverBesideSidebar: `@media (width >= ${breakpoints.sidebar}) and (width < ${breakpoints.panelCoverBesideSidebar})`
    }
  },
  utilities: {
    extend: {
      // Panda writes `outline: none` as a transparent ring, which forced colors paint on every control
      // at rest. Each control draws its own focus ring, so `none` stays none.
      outline: {transform: (value: string) => ({outline: value})}
    }
  },
  globalFontface: FONT_FACES,
  themes,
  // A theme's CSS ships in the stylesheet, so a page that sets one paints in it from the first frame.
  staticCss: {themes: Object.keys(themes)},
  globalCss: {
    html: {
      colorScheme: 'light dark',
      WebkitTextSizeAdjust: '100%',
      textSizeAdjust: '100%'
    },
    '.light': {colorScheme: 'light'},
    '.dark': {colorScheme: 'dark'},
    'code, pre': {fontFamily: 'code'},
    // The head script picks the platform before the body paints, so only the shown label takes room.
    // Reserving the wider one would leave a gap around ⌘.
    '[data-modifier-key]': {whiteSpace: 'nowrap'},
    '[data-modifier-key] > span': {display: 'none', visibility: 'hidden'},
    ':root:not([data-keyboard-platform="mac"]) [data-modifier-key] > [data-keyboard="other"]': {
      display: 'inline',
      visibility: 'inherit'
    },
    ':root[data-keyboard-platform="mac"] [data-modifier-key] > [data-keyboard="mac"]': {
      display: 'inline',
      visibility: 'inherit'
    },
    kbd: {
      fontFamily: 'code',
      fontSize: 'inherit',
      color: 'code.text',
      background: 'code.bg.inline',
      paddingInline: 'chip.inline',
      borderWidth: 'control',
      borderStyle: 'solid',
      borderColor: 'border',
      borderRadius: 'row',
      whiteSpace: 'nowrap'
    },
    // Text the server wrote in its locale keeps its box but doesn't show while the reader's differs,
    // until it's written again in theirs. A box the reader is typing in shows what they type.
    'html[data-locale-pending] [data-locale="en-US"]:not(:focus)': {
      color: 'transparent',
      WebkitTextFillColor: 'transparent'
    },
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
    containerNames,
    containers,
    keyframes,
    tokens,
    semanticTokens,
    recipes: {
      button: buttonRecipe,
      cardGrid: cardGridRecipe,
      chip: chipRecipe,
      icon: iconRecipe,
      inlineCode: inlineCodeRecipe,
      inlineSeparator: inlineSeparatorRecipe,
      link: linkRecipe,
      pageBody: pageBodyRecipe,
      resizeHandle: resizeHandleRecipe,
      skeleton: skeletonRecipe,
      statusDot: statusDotRecipe,
      sweepLine: sweepLineRecipe,
      themeToggle: themeToggleRecipe
    },
    slotRecipes: {
      brandMark: brandMarkRecipe,
      card: cardRecipe,
      checkbox: checkboxRecipe,
      choicePills: choicePillsRecipe,
      colorPicker: colorPickerRecipe,
      controlGrid: controlGridRecipe,
      controlHead: controlHeadRecipe,
      datePicker: datePickerRecipe,
      copyBlock: copyBlockRecipe,
      dialog: dialogRecipe,
      fileField: fileFieldRecipe,
      menu: menuRecipe,
      meter: meterRecipe,
      nativeSelect: nativeSelectRecipe,
      notice: noticeRecipe,
      numberField: numberFieldRecipe,
      popover: popoverRecipe,
      versionSelect: versionSelectRecipe,
      radioGroup: radioGroupRecipe,
      searchField: searchFieldRecipe,
      sectionNavigation: sectionNavigationRecipe,
      segmentedControl: segmentedControlRecipe,
      sheet: sheetRecipe,
      sidePanel: sidePanelRecipe,
      slider: sliderRecipe,
      spinner: spinnerRecipe,
      steps: stepsRecipe,
      switchControl: switchControlRecipe,
      tabBar: tabBarRecipe,
      taggedWordmark: taggedWordmarkRecipe,
      textField: textFieldRecipe,
      tooltip: tooltipRecipe,
      valueTree: valueTreeRecipe,
      wordmark: wordmarkRecipe
    }
  }
});
