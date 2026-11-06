import {defineSemanticTokens, defineTokens} from '@pandacss/dev';

/*
 * Types.
 */

type TokenRef = `{${string}}`;

/**
 * A role's value in each mode. `more` is for a reader who asks for more contrast, and `forced` is the
 * system color forced-colors mode paints with.
 */
type ModeValues = {
  light: string;
  dark: string;
  lightMore?: string;
  darkMore?: string;
  forced: string;
};

/*
 * Constants.
 */

/**
 * The raw scales, named for what each value is. Components never use these directly. They use the
 * role-named semantic tokens below, which point at them.
 */
export const tokens = defineTokens({
  colors: {
    white: {value: '#ffffff'},
    ink: {
      50: {value: '#f3f5f9'},
      100: {value: '#e6ebf5'},
      200: {value: '#d3dae6'},
      400: {value: '#8b96ab'},
      500: {value: '#556073'},
      800: {value: '#232c3d'},
      850: {value: '#141a26'},
      900: {value: '#0f1521'},
      950: {value: '#0b0e14'}
    },
    sky: {
      300: {value: '#5ac8fa'},
      // Darker than the dark mode's sky, so accent text keeps 4.5:1 contrast on white.
      700: {value: '#0877ab'}
    },
    // The colors forced-colors mode paints with, which the system picks.
    system: {
      canvas: {value: 'Canvas'},
      canvasText: {value: 'CanvasText'},
      buttonBorder: {value: 'ButtonBorder'},
      highlight: {value: 'Highlight'},
      highlightText: {value: 'HighlightText'}
    }
  },
  fonts: {
    sans: {value: "'Typerion Sans', system-ui, sans-serif"},
    // Michroma is for titles and headings, in sentence case, at weight 400 only.
    display: {value: "'Michroma', system-ui, sans-serif"}
  },
  fontSizes: {
    xs: {value: '0.8rem'},
    sm: {value: '0.85rem'}
  },
  fontWeights: {
    regular: {value: '400'},
    medium: {value: '500'},
    semibold: {value: '600'}
  },
  lineHeights: {
    none: {value: '1'},
    normal: {value: '1.5'}
  },
  sizes: {
    4: {value: '1rem'},
    7: {value: '1.75rem'},
    8: {value: '2rem'},
    11: {value: '2.75rem'}
  },
  spacing: {
    0.5: {value: '0.125rem'},
    1: {value: '0.25rem'},
    1.5: {value: '0.375rem'},
    2: {value: '0.5rem'},
    3: {value: '0.75rem'}
  },
  borderWidths: {
    1: {value: '1px'},
    2: {value: '2px'}
  },
  radii: {
    sm: {value: '4px'},
    md: {value: '6px'}
  },
  shadows: {
    md: {value: '0 2px 8px rgb(0 0 0 / 0.2)'}
  },
  aspectRatios: {
    square: {value: '1 / 1'}
  },
  opacity: {
    45: {value: '0.45'}
  }
});

/** The roles components style by. Each color has a value in every mode. */
export const semanticTokens = defineSemanticTokens({
  colors: {
    page: {
      value: computeModes({
        light: '{colors.ink.50}',
        dark: '{colors.ink.950}',
        forced: '{colors.system.canvas}'
      })
    },
    surface: {
      value: computeModes({
        light: '{colors.white}',
        dark: '{colors.ink.850}',
        forced: '{colors.system.canvas}'
      })
    },
    text: {
      DEFAULT: {
        value: computeModes({
          light: '{colors.ink.900}',
          dark: '{colors.ink.100}',
          forced: '{colors.system.canvasText}'
        })
      },
      muted: {
        value: computeModes({
          light: '{colors.ink.500}',
          dark: '{colors.ink.400}',
          lightMore: '{colors.ink.900}',
          darkMore: '{colors.ink.100}',
          forced: '{colors.system.canvasText}'
        })
      }
    },
    border: {
      value: computeModes({
        light: '{colors.ink.200}',
        dark: '{colors.ink.800}',
        lightMore: '{colors.ink.500}',
        darkMore: '{colors.ink.400}',
        forced: '{colors.system.buttonBorder}'
      })
    },
    accent: {
      value: computeModes({
        light: '{colors.sky.700}',
        dark: '{colors.sky.300}',
        forced: '{colors.system.highlight}'
      })
    },
    // Text on a surface filled with the accent: the page's ink, so it keeps 4.5:1 on the accent.
    onAccent: {
      value: computeModes({
        light: '{colors.ink.50}',
        dark: '{colors.ink.950}',
        forced: '{colors.system.highlightText}'
      })
    },
    focusRing: {
      value: computeModes({
        light: '{colors.sky.700}',
        dark: '{colors.sky.300}',
        forced: '{colors.system.highlight}'
      })
    },
    // A tooltip is inverted from the page, so it stands off whatever it covers.
    tooltip: {
      bg: {
        value: computeModes({
          light: '{colors.ink.900}',
          dark: '{colors.ink.100}',
          forced: '{colors.system.canvasText}'
        })
      },
      text: {
        value: computeModes({
          light: '{colors.ink.50}',
          dark: '{colors.ink.950}',
          forced: '{colors.system.canvas}'
        })
      }
    }
  },
  // The tints a control's states lay over its own fill. A plain control's tint toward the text's ink,
  // darker on light and lighter on dark, and a pressed one is a step past a hovered one. A filled
  // control's tints darken its fill in either mode, and further, since a strong fill hides a faint tint.
  // Each mode names its ink, since a tint resolved once at the root would miss a pinned mode's ink.
  gradients: {
    hoverTint: {value: computeTintModes('{colors.ink.900}', '{colors.ink.100}', 7)},
    pressedTint: {value: computeTintModes('{colors.ink.900}', '{colors.ink.100}', 12)},
    filledHoverTint: {value: computeTintModes('{colors.ink.900}', '{colors.ink.950}', 15)},
    filledPressedTint: {value: computeTintModes('{colors.ink.900}', '{colors.ink.950}', 20)}
  },
  fonts: {
    body: {value: '{fonts.sans}'},
    heading: {value: '{fonts.display}'}
  },
  fontSizes: {
    control: {DEFAULT: {value: '{fontSizes.sm}'}, sm: {value: '{fontSizes.xs}'}},
    tooltip: {value: '{fontSizes.xs}'}
  },
  fontWeights: {
    control: {value: '{fontWeights.medium}'}
  },
  lineHeights: {
    control: {value: '{lineHeights.none}'},
    body: {value: '{lineHeights.normal}'}
  },
  sizes: {
    // A bar's controls are `md`, a cell header's `sm`.
    control: {md: {value: '{sizes.8}'}, sm: {value: '{sizes.7}'}},
    icon: {value: '{sizes.4}'},
    // A finger's reach on a coarse pointer. Past WCAG 2.5.8's 24px, as the platform guidelines ask.
    touchTarget: {value: '{sizes.11}'}
  },
  spacing: {
    control: {gap: {value: '{spacing.1.5}'}, inline: {value: '{spacing.3}'}},
    tooltip: {block: {value: '{spacing.1}'}, inline: {value: '{spacing.2}'}},
    focusRing: {offset: {value: '{spacing.0.5}'}}
  },
  borderWidths: {
    control: {DEFAULT: {value: '{borderWidths.1}'}, more: {value: '{borderWidths.2}'}},
    focusRing: {value: '{borderWidths.2}'}
  },
  radii: {
    control: {value: '{radii.md}'},
    tooltip: {value: '{radii.sm}'}
  },
  shadows: {
    tooltip: {value: '{shadows.md}'}
  },
  opacity: {
    // Faint enough that a control that can't act reads so on a touch screen, with no hover to judge by.
    disabled: {value: '{opacity.45}'}
  }
});

/*
 * Helpers.
 */

/**
 * A role's value for every mode: the system's color scheme by default, and the `light` and `dark`
 * classes when the reader pins one. Each scheme nests its own more-contrast and forced-colors values, so
 * a pinned scheme's class never outranks a contrast preference.
 */
function computeModes({light, dark, lightMore = light, darkMore = dark, forced}: ModeValues) {
  const lightModes = {base: light, _moreContrast: lightMore, _highContrast: forced};
  const darkModes = {base: dark, _moreContrast: darkMore, _highContrast: forced};
  return {...lightModes, _osDark: darkModes, _light: lightModes, _dark: darkModes};
}

/** A tint toward `lightInk` in light mode and `darkInk` in dark, at `percent`. Forced colors draw none. */
function computeTintModes(lightInk: TokenRef, darkInk: TokenRef, percent: number) {
  return computeModes({
    light: computeTintLayer(lightInk, percent),
    dark: computeTintLayer(darkInk, percent),
    forced: 'none'
  });
}

/** A layer of `toward` at `percent`, as a background image that tints whatever fill it covers. */
function computeTintLayer(toward: TokenRef, percent: number): string {
  const tint = `color-mix(in srgb, ${toward} ${percent}%, transparent)`;
  return `linear-gradient(${tint}, ${tint})`;
}
