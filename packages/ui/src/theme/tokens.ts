import {defineSemanticTokens, defineThemeContract, defineTokens} from '@pandacss/dev';

import {NARROW, SIDE_PANEL_REM, SIDEBAR_REM} from '#/breakpoints.ts';
import {MORE_CONTRAST, ORBIT_ACCENT, PALETTE} from '#/palette.ts';
import type {ColorScheme, PaletteRole} from '#/palette.ts';
import {SIDEBAR_DEFAULT_REM, SIDEBAR_MAX_REM, SIDEBAR_MIN_REM} from '#/sidebarSizing.ts';
import {SLIDER_THUMB_REM} from '#/theme/controlVars.ts';
import {FONT_STACKS} from '#/theme/fontFaces.ts';
import {POPOVER_EDGE_PX} from '#/theme/popoverEdge.ts';
import {FILLED_TINT_PERCENT, INLINE_CODE_TINT_PERCENT, TINT_PERCENT} from '#/theme/tints.ts';

/*
 * Types.
 */

type TokenRef = `{${string}}`;

type ModeValues = {
  light: string;
  dark: string;
  lightMore: string;
  darkMore: string;
  forced: string;
};

type RoleRef = (role: PaletteRole) => TokenRef;

type RoleRefs = (mode: SchemeMode) => RoleRef;

type Contrast = 'normal' | 'more';

type SchemeMode = {scheme: ColorScheme; contrast: Contrast};

type SystemColor = 'canvas' | 'canvasText' | 'buttonBorder' | 'highlight' | 'highlightText';

/*
 * Constants.
 */

/**
 * Forced-colors mode has no system colors for meaning,
 * so success, syntax roles and the like take the text's.
 */
const FORCED_COLORS: Readonly<Record<PaletteRole, SystemColor>> = {
  page: 'canvas',
  surface: 'canvas',
  raised: 'canvas',
  border: 'buttonBorder',
  text: 'canvasText',
  textMuted: 'canvasText',
  accent: 'highlight',
  onAccent: 'highlightText',
  codeBg: 'canvas',
  codeText: 'canvasText',
  success: 'canvasText',
  warning: 'canvasText',
  danger: 'canvasText',
  syntaxKeyword: 'canvasText',
  syntaxString: 'canvasText',
  syntaxNumber: 'canvasText',
  syntaxComment: 'canvasText',
  syntaxType: 'canvasText',
  syntaxFunction: 'canvasText',
  syntaxPunctuation: 'canvasText',
  brandPillar: 'canvasText',
  brandSatellite: 'canvasText',
  brandOrbit: 'canvasText'
};

/** Yields 8.6:1 contrast in light and 6.75:1 in dark. */
const TOOLTIP_MUTED_PERCENT = 70;

const ACCENT_HOVER_PERCENT = 15;

const DROP_TINT_PERCENT = 7;

/** How far the text mixes into an off switch's track and an empty checkbox's edge. */
const TOGGLE_MIX_PERCENT = {track: 25, trackHover: 35, edge: 40} as const;

/** How far an on switch's track darkens toward the text under a pointer. */
const TOGGLE_ON_HOVER_PERCENT = 15;

const HALO_PERCENT = {hover: 18, pressed: 32} as const;

const SWATCH_EDGE_PERCENT = 25;

/** How far the accent fills a calendar day while pressed, and the days between a range's two ends. */
const CALENDAR_PERCENT = {pressed: 25, between: 22} as const;

/** How much of the accent each strength of the busy sweep shows, from barely there to a little present. */
const SWEEP_PERCENT = {faint: 50, moderate: 100, present: 100} as const;

const SPLIT_COLUMN = '58rem';

/**
 * One column of author controls: room for a written date and its calendar button, and four columns
 * across a cell in the wide column. Controls stand `CONTROL_GAP_REM` apart both ways, the `4` spacing
 * step that `spacing.controlGrid.gap` names.
 */
const CONTROL_COLUMN_REM = 12.5;
const CONTROL_GAP_REM = 1;

/**
 * Container widths, used as `@<name>/<size>`, such as `@article/split`. `split` is as wide as two
 * columns side by side need. Below `dateRangeStack` a date range stacks its two days. `controlsTwo` and
 * `controlsFour` are where a control grid fits two and four columns, so a control spans no more
 * columns than there are.
 */
export const containers = {
  split: SPLIT_COLUMN,
  controlsTwo: `${2 * CONTROL_COLUMN_REM + CONTROL_GAP_REM}rem`,
  controlsFour: `${4 * CONTROL_COLUMN_REM + 3 * CONTROL_GAP_REM}rem`,
  dateRangeStack: '25rem',
  dateTimeWrap: '28rem',
  pageActions: NARROW,
  /** Two `card.min` widths and `cardGrid.gap`, where the grid gains its second column. */
  cardPair: '44.75rem',
  pageActionsWide: '34.5rem'
} as const;

/** Containers a layout names, so a query can ask about one past nearer containers. */
export const containerNames = ['article', 'pageBar', 'controlGrid'];

/** A phone whose spinners animate, so a spinner can stand in for its label. */
export const NARROW_WITH_MOTION = `@media (max-width: ${NARROW}) and (prefers-reduced-motion: no-preference)`;

export const tokens = defineTokens({
  colors: {
    light: computeRawColors(PALETTE.light),
    dark: computeRawColors(PALETTE.dark),
    lightMore: computeRawColors(MORE_CONTRAST.light),
    darkMore: computeRawColors(MORE_CONTRAST.dark),
    system: {
      canvas: {value: 'Canvas'},
      canvasText: {value: 'CanvasText'},
      buttonBorder: {value: 'ButtonBorder'},
      highlight: {value: 'Highlight'},
      highlightText: {value: 'HighlightText'},
      grayText: {value: 'GrayText'}
    },
    // Dims the page behind a dialog in either scheme, as a shadow does.
    shade: {value: 'rgb(0 0 0 / 0.45)'}
  },
  fonts: {
    sans: {value: FONT_STACKS.body},
    // Michroma has one weight, 400.
    display: {value: FONT_STACKS.display},
    mono: {value: FONT_STACKS.mono}
  },
  fontSizes: {
    0.6: {value: '0.6rem'},
    0.68: {value: '0.68rem'},
    0.7: {value: '0.7rem'},
    0.75: {value: '0.75rem'},
    0.8: {value: '0.8rem'},
    0.85: {value: '0.85rem'},
    0.875: {value: '0.875rem'},
    0.9: {value: '0.9rem'},
    0.95: {value: '0.95rem'},
    1: {value: '1rem'},
    1.05: {value: '1.05rem'},
    1.1: {value: '1.1rem'},
    1.15: {value: '1.15rem'},
    1.2: {value: '1.2rem'},
    1.25: {value: '1.25rem'},
    1.4: {value: '1.4rem'},
    1.5: {value: '1.5rem'}
  },
  // Typerion Sans has faces at 400 and 600 only, so anything bolder is 600.
  fontWeights: {
    regular: {value: '400'},
    medium: {value: '500'},
    semibold: {value: '600'}
  },
  lineHeights: {
    1: {value: '1'},
    1.25: {value: '1.25'},
    1.4: {value: '1.4'},
    1.45: {value: '1.45'},
    1.5: {value: '1.5'},
    1.6: {value: '1.6'},
    rem115: {value: '1.15rem'},
    rem130: {value: '1.3rem'}
  },
  letterSpacings: {
    wide: {value: '0.08em'}
  },
  sizes: {
    0: {value: '0'},
    2: {value: '0.5rem'},
    3: {value: '0.75rem'},
    4: {value: '1rem'},
    7: {value: '1.75rem'},
    8: {value: '2rem'},
    4.4: {value: `${SLIDER_THUMB_REM}rem`},
    4.5: {value: '1.125rem'},
    6: {value: '1.5rem'},
    16: {value: '4rem'},
    40: {value: '10rem'},
    48: {value: '12rem'},
    50: {value: `${CONTROL_COLUMN_REM}rem`},
    5: {value: '1.25rem'},
    9: {value: '2.25rem'},
    11: {value: '2.75rem'},
    12: {value: '3rem'},
    44: {value: '11rem'},
    58: {value: '14.5rem'},
    88: {value: '22rem'},
    22: {value: '5.5rem'},
    28: {value: '7rem'},
    30: {value: '7.5rem'},
    60: {value: '15rem'},
    64: {value: '16rem'},
    75: {value: `${SIDEBAR_REM}rem`},
    96: {value: `${SIDE_PANEL_REM}rem`},
    sidebarDefault: {value: `${SIDEBAR_DEFAULT_REM}rem`},
    sidebarMin: {value: `${SIDEBAR_MIN_REM}rem`},
    sidebarMax: {value: `${SIDEBAR_MAX_REM}rem`},
    128: {value: '32rem'},
    14: {value: '3.5rem'},
    160: {value: '40rem'},
    176: {value: '44rem'},
    192: {value: '48rem'},
    300: {value: '75rem'},
    px6: {value: '6px'},
    px30: {value: '30px'},
    fitContent: {value: 'fit-content'},
    maxContent: {value: 'max-content'},
    232: {value: SPLIT_COLUMN},
    // WCAG 2.5.8's minimum target, in CSS pixels whatever the text size.
    pointer: {value: '24px'},
    px1: {value: '1px'},
    px2: {value: '2px'},
    px4: {value: '4px'},
    px12: {value: '12px'},
    px20: {value: '20px'},
    ch400: {value: '4ch'},
    // The measure for a page's lede, about twelve words a line.
    ch720: {value: '72ch'},
    dvh100: {value: '100dvh'},
    pct40: {value: '40%'},
    pct100: {value: '100%'},
    pctLessPx: {value: 'calc(100% - 1px)'},
    pctMorePx: {value: 'calc(100% + 1px)'},
    em40: {value: '0.4em'},
    em60: {value: '0.6em'},
    em80: {value: '0.8em'},
    em140: {value: '1.4em'},
    em100: {value: '1em'},
    em110: {value: '1.1em'},
    // Michroma's `TYPERION` advances total 15004/2048 em, plus tracking on all eight letters.
    wordmark: {value: 'calc(7.326171875em + 8 * {letterSpacings.pageBrand})'},
    // The capital-height measure of the body-sized monospace face.
    cap62: {value: '0.62rem'},
    // One line of the element's own text, at its own line height.
    lh100: {value: '1lh'}
  },
  spacing: {
    0: {value: '0'},
    px: {value: '1px'},
    px2: {value: '2px'},
    px3: {value: '3px'},
    px5: {value: '5px'},
    pct50: {value: '50%'},
    em15: {value: '0.15em'},
    em35: {value: '0.35em'},
    'em37.5': {value: '0.375em'},
    em40: {value: '0.4em'},
    em50: {value: '0.5em'},
    0.2: {value: '0.05rem'},
    0.4: {value: '0.1rem'},
    0.5: {value: '0.125rem'},
    0.6: {value: '0.15rem'},
    0.8: {value: '0.2rem'},
    1: {value: '0.25rem'},
    1.2: {value: '0.3rem'},
    1.4: {value: '0.35rem'},
    1.5: {value: '0.375rem'},
    1.6: {value: '0.4rem'},
    1.8: {value: '0.45rem'},
    2: {value: '0.5rem'},
    2.2: {value: '0.55rem'},
    2.4: {value: '0.6rem'},
    2.6: {value: '0.65rem'},
    2.8: {value: '0.7rem'},
    3: {value: '0.75rem'},
    3.2: {value: '0.8rem'},
    3.6: {value: '0.9rem'},
    4: {value: '1rem'},
    5: {value: '1.25rem'},
    6: {value: '1.5rem'},
    7: {value: '1.75rem'}
  },
  borderWidths: {
    0: {value: '0'},
    1: {value: '1px'},
    1.5: {value: '1.5px'},
    2: {value: '2px'}
  },
  radii: {
    2: {value: '2px'},
    3.2: {value: '0.2rem'},
    4: {value: '4px'},
    5: {value: '5px'},
    5.6: {value: '0.35rem'},
    6: {value: '6px'},
    8: {value: '8px'},
    10: {value: '10px'},
    999: {value: '999px'},
    half: {value: '50%'}
  },
  shadows: {
    xs: {value: '0 1px 2px rgb(0 0 0 / 0.08)'},
    sm: {value: '0 1px 2px rgb(0 0 0 / 0.2)'},
    thumb: {value: '0 1px 3px rgb(0 0 0 / 0.3)'},
    // A dark edge inside and out, so a white ring reads on any color, white included.
    darkEdge: {value: '0 0 0 1px rgb(0 0 0 / 0.5), inset 0 0 0 1px rgb(0 0 0 / 0.5)'},
    md: {value: '0 2px 8px rgb(0 0 0 / 0.2)'},
    lg: {value: '0 8px 24px rgb(0 0 0 / 0.25)'}
  },
  zIndex: {
    1: {value: 1},
    2: {value: 2},
    10: {value: 10},
    40: {value: 40},
    41: {value: 41},
    50: {value: 50},
    60: {value: 60},
    61: {value: 61},
    100: {value: 100}
  },
  durations: {
    0: {value: '0s'},
    120: {value: '120ms'},
    140: {value: '140ms'},
    150: {value: '150ms'},
    180: {value: '180ms'},
    200: {value: '200ms'},
    800: {value: '800ms'},
    2000: {value: '2s'}
  },
  easings: {
    out: {value: 'ease-out'},
    inOut: {value: 'ease-in-out'},
    reveal: {value: 'cubic-bezier(0.1, 1.18, 0, 1)'},
    tooltipScale: {value: 'cubic-bezier(0.32, 0.72, 0, 1)'},
    dialog: {value: 'cubic-bezier(0.165, 0.84, 0.44, 1)'}
  },
  aspectRatios: {
    square: {value: '1 / 1'},
    // The link-preview image's size every chat and social platform documents.
    '1200x630': {value: '1200 / 630'}
  },
  opacity: {
    0: {value: '0'},
    45: {value: '0.45'},
    50: {value: '0.5'},
    60: {value: '0.6'},
    100: {value: '1'}
  }
});

/** The design system's prefix keeps keyframe names distinct in CSS's shared namespace. */
export const keyframes = {
  'ty-spin': {to: {transform: 'rotate(360deg)'}},
  'ty-appear': {to: {opacity: '1'}},
  'ty-breathe': {'50%': {opacity: '0.4'}},
  // Across its line and out the far end, from just before the near one. Its width is a share of the line.
  'ty-sweep': {from: {transform: 'translateX(-100%)'}, to: {transform: 'translateX(250%)'}}
};

const ACCENT_ROLES = computeAccentRoles(computeRoleRef);

/** The roles components style by. Each color has a value in every mode. */
export const semanticTokens = defineSemanticTokens({
  colors: {
    page: computeRole('page'),
    surface: computeRole('surface'),
    raised: computeRole('raised'),
    border: computeRole('border'),
    text: {
      DEFAULT: computeRole('text'),
      muted: computeRole('textMuted'),
      // What can't act. Elsewhere a fade says so. Forced colors paint opaque, so the system's own color
      // for it does.
      disabled: {value: computeSchemeModes(ref => ref('textMuted'), '{colors.system.grayText}')}
    },
    // Accent marks links, the page's primary action, the Run glyph (it executes code), and a control's
    // live value (a slider's filled track, a checked box, a selected item). Glyphs that only show what
    // kind of control something is (chevrons, the calendar, Reset) are neutral.
    accent: ACCENT_ROLES.accent,
    onAccent: ACCENT_ROLES.onAccent,
    accentHover: ACCENT_ROLES.accentHover,
    focusRing: ACCENT_ROLES.focusRing,
    // Behind a dialog. Forced colors keep its alpha, so it dims there too.
    scrim: {value: computeSchemeModes(() => '{colors.shade}', '{colors.shade}')},
    dropTint: ACCENT_ROLES.dropTint,
    selection: ACCENT_ROLES.selection,
    // The thumb is white in either scheme so it shows on both tracks. Forced colors use system colors.
    toggle: {
      track: {
        DEFAULT: {
          value: computeSchemeModes(
            ref => computeMix(ref('text'), TOGGLE_MIX_PERCENT.track),
            '{colors.system.canvas}'
          )
        },
        hover: {
          value: computeSchemeModes(
            ref => computeMix(ref('text'), TOGGLE_MIX_PERCENT.trackHover),
            '{colors.system.canvas}'
          )
        },
        onHover: ACCENT_ROLES.toggleOnHover
      },
      edge: {
        value: computeSchemeModes(
          ref => computeMix(ref('text'), TOGGLE_MIX_PERCENT.edge),
          '{colors.system.canvasText}'
        )
      },
      thumb: {value: computeSchemeModes(() => '{colors.light.surface}', '{colors.system.canvasText}')}
    },
    calendar: {pressed: ACCENT_ROLES.calendarPressed, between: ACCENT_ROLES.calendarBetween},
    // White on every scheme and in forced colors, since it rings a color the reader picks, not the page.
    colorThumb: {value: computeSchemeModes(() => '{colors.light.surface}', '{colors.light.surface}')},
    code: {
      bg: {
        DEFAULT: computeRole('codeBg'),
        // A chip set in a line: inline code, a key, a label. Dark's code well sinks below the surface, too
        // close to it to read as a chip, so dark lifts it with a tint that holds its step on any surface.
        inline: {
          value: computeSchemeModes(
            (ref, {scheme}) =>
              scheme === 'dark' ? computeMix(ref('text'), INLINE_CODE_TINT_PERCENT) : ref('codeBg'),
            '{colors.system.canvas}'
          )
        }
      },
      text: computeRole('codeText')
    },
    // The highlight that sweeps a divider while slow work runs, at each strength.
    sweep: {
      faint: ACCENT_ROLES.sweepFaint,
      moderate: ACCENT_ROLES.sweepModerate,
      present: ACCENT_ROLES.sweepPresent
    },
    avatar: {guest: computeRole('codeBg')},
    success: computeRole('success'),
    warning: computeRole('warning'),
    danger: computeRole('danger'),
    syntax: {
      keyword: computeRole('syntaxKeyword'),
      string: computeRole('syntaxString'),
      number: computeRole('syntaxNumber'),
      comment: computeRole('syntaxComment'),
      type: computeRole('syntaxType'),
      function: computeRole('syntaxFunction'),
      punctuation: computeRole('syntaxPunctuation')
    },
    brand: {
      pillar: computeRole('brandPillar'),
      satellite: computeRole('brandSatellite'),
      orbit: computeRole('brandOrbit')
    },
    tooltip: {
      bg: computeRole('text'),
      text: computeRole('page'),
      muted: {
        value: computeSchemeModes(
          (ref, {contrast}) =>
            contrast === 'more'
              ? ref('page')
              : `color-mix(in srgb, ${ref('page')} ${TOOLTIP_MUTED_PERCENT}%, ${ref('text')})`,
          '{colors.system.canvas}'
        )
      }
    }
  },
  // Each mode names its ink, since a tint resolved once at the root would miss a pinned mode's ink.
  gradients: {
    scrollEdges: {
      value: computeSchemeModes(
        ref =>
          `linear-gradient(${ref('surface')} 30%, transparent), linear-gradient(transparent, ${ref('surface')} 70%), radial-gradient(farthest-side at 50% 0, ${ref('border')}, transparent), radial-gradient(farthest-side at 50% 100%, ${ref('border')}, transparent)`,
        'none'
      )
    },
    hoverTint: {value: computeTintModes(TINT_PERCENT.hover)},
    activeTint: {value: computeTintModes(TINT_PERCENT.active)},
    pressedTint: {value: computeTintModes(TINT_PERCENT.pressed)},
    activeHoverTint: {value: computeTintModes(TINT_PERCENT.activeHover)},
    nestedTint: {value: computeTintModes(TINT_PERCENT.nested)},
    filledHoverTint: {value: computeTintModes(FILLED_TINT_PERCENT.hover)},
    filledActiveTint: {value: computeTintModes(FILLED_TINT_PERCENT.active)},
    filledPressedTint: {value: computeTintModes(FILLED_TINT_PERCENT.pressed)},
    filledActiveHoverTint: {value: computeTintModes(FILLED_TINT_PERCENT.activeHover)}
  },
  fonts: {
    body: {value: '{fonts.sans}'},
    heading: {value: '{fonts.display}'},
    code: {value: '{fonts.mono}'}
  },
  fontSizes: {
    control: {DEFAULT: {value: '{fontSizes.0.85}'}, sm: {value: '{fontSizes.0.8}'}},
    pageBrand: {value: '{fontSizes.0.8}'},
    pageTitle: {value: '{fontSizes.0.95}'},
    tooltip: {value: '{fontSizes.0.8}'},
    dialogHeading: {value: '{fontSizes.0.9}'},
    sidePanelHeading: {value: '{fontSizes.1}'},
    chip: {value: '{fontSizes.0.7}'},
    file: {
      drop: {value: '{fontSizes.0.95}'},
      name: {value: '{fontSizes.0.85}'},
      hint: {value: '{fontSizes.0.8}'}
    },
    row: {DEFAULT: {value: '{fontSizes.0.9}'}, heading: {value: '{fontSizes.0.75}'}},
    card: {description: {value: '{fontSizes.0.9}'}},
    notice: {value: '{fontSizes.0.95}'},
    avatar: {value: '{fontSizes.0.75}'},
    label: {value: '{fontSizes.0.85}'},
    hint: {value: '{fontSizes.0.8}'},
    // Safari on a phone zooms the page into a focused field whose text is under 16px.
    field: {value: '{fontSizes.1}'},
    form: {heading: {value: '{fontSizes.1.25}'}, note: {value: '{fontSizes.0.85}'}},
    choice: {value: '{fontSizes.0.9}'},
    tab: {value: '{fontSizes.0.75}'},
    pickerField: {value: '{fontSizes.0.9}'},
    calendar: {
      heading: {value: '{fontSizes.0.95}'},
      day: {value: '{fontSizes.0.85}'},
      weekday: {value: '{fontSizes.0.75}'}
    },
    // An author control's name and its value, in the code face, as the cell that declared it writes them.
    authorControl: {value: '{fontSizes.0.8}'},
    // An inspected value's rows, in the code face at a log's size.
    valueTree: {value: '{fontSizes.0.8}'}
  },
  fontWeights: {
    pageTitle: {value: '{fontWeights.semibold}'},
    control: {value: '{fontWeights.medium}'},
    label: {value: '{fontWeights.medium}'},
    chip: {value: '{fontWeights.semibold}'},
    card: {title: {value: '{fontWeights.semibold}'}},
    avatar: {value: '{fontWeights.semibold}'},
    sidePanelHeading: {value: '{fontWeights.semibold}'},
    // A section's heading in the body face, such as a notebook's Sources.
    sectionHeading: {value: '{fontWeights.semibold}'},
    // Michroma has one weight.
    heading: {value: '{fontWeights.regular}'}
  },
  letterSpacings: {
    pageBrand: {value: '{letterSpacings.wide}'}
  },
  lineHeights: {
    control: {value: '{lineHeights.1}'},
    inlineCode: {value: '{lineHeights.1}'},
    body: {value: '{lineHeights.1.5}'},
    code: {value: '{lineHeights.1.6}'},
    tip: {value: '{lineHeights.1.4}'},
    field: {value: '{lineHeights.1.45}'},
    chip: {value: '{lineHeights.1.4}'},
    // Each of a file field's lines keeps its height, so the field is as tall with a file as without.
    file: {title: {value: '{lineHeights.rem130}'}, hint: {value: '{lineHeights.rem115}'}}
  },
  sizes: {
    fill: {value: '{sizes.pct100}'},
    // The least a frame still drawing keeps, since browsers throttle a cross-origin frame with no area.
    pendingFrame: {value: '{sizes.px1}'},
    // A busy sweep's line at each strength, and the share of the line its highlight covers.
    sweep: {
      faint: {value: '{sizes.px1}'},
      moderate: {value: '{sizes.px1}'},
      present: {value: '{sizes.px2}'},
      segment: {value: '{sizes.pct40}'}
    },
    pageBar: {value: '{sizes.12}'},
    pageBarClearance: {
      value: {
        base: 'calc({sizes.pageBar} + {spacing.floating.gap})',
        _pointerCoarse:
          'calc(max({sizes.pageBar}, {sizes.touchTarget} + 2 * {spacing.pageBar.block} + {borderWidths.control}) + {spacing.floating.gap})'
      }
    },
    // The narrowest a page title's text gets before it truncates.
    pageTitle: {value: '{sizes.16}'},
    pageWordmark: {value: '{sizes.wordmark}'},
    dataGrid: {
      row: {value: '{sizes.px30}'},
      rowHeader: {value: '{sizes.14}'},
      flag: {value: '{sizes.px6}'}
    },
    vim: {commandLine: {value: '{sizes.160}'}},
    control: {md: {value: '{sizes.8}'}, sm: {value: '{sizes.7}'}},
    field: {value: '{sizes.9}'},
    form: {
      // The widest a single-column form grows, so its fields keep a short line on a wide screen.
      column: {value: '{sizes.96}'}
    },
    // The narrowest a card gets beside another, wide enough that most descriptions take a line or two.
    card: {min: {value: '{sizes.88}'}},
    // The narrowest a notice's text gets before its actions wrap under it.
    notice: {text: {value: '{sizes.64}'}},
    segment: {value: 'calc({sizes.control.md} - 2 * {spacing.segment.inset})'},
    checkbox: {box: {value: '{sizes.4.5}'}, mark: {value: '{sizes.em80}'}},
    radio: {dot: {value: '{sizes.2}'}},
    switch: {
      track: {width: {value: '{sizes.9}'}, height: {value: '{sizes.5}'}},
      thumb: {value: 'calc({sizes.switch.track.height} - 2 * {spacing.switch.inset})'}
    },
    searchField: {value: '{sizes.64}'},
    numberField: {value: '{sizes.28}'},
    icon: {
      DEFAULT: {value: '{sizes.4}'},
      xs: {value: '{sizes.3}'},
      xl: {value: '{sizes.7}'},
      label: {value: '{sizes.em110}'},
      text: {value: '{sizes.em100}'}
    },
    chevron: {value: '{sizes.em40}'},
    menu: {value: '{sizes.44}'},
    avatar: {value: '{sizes.6}'},
    tip: {value: '{sizes.64}'},
    sidePanel: {value: '{sizes.96}'},
    dialog: {value: '{sizes.128}'},
    sectionedDialog: {value: '{sizes.232}'},
    sectionedDialogHeight: {value: '{sizes.192}'},
    scrollCover: {value: '{sizes.8}'},
    scrollShadow: {value: '{sizes.3}'},
    sectionNavigation: {
      column: {value: '{sizes.40}'},
      height: {value: '{sizes.96}'}
    },
    // React Aria's sheet slides out only while narrower than the window, and would stay mid-exit at its
    // full width, so it leaves a pixel.
    sheet: {value: '{sizes.pctLessPx}'},
    sheetExit: {value: '{sizes.pctMorePx}'},
    file: {lines: {value: '{sizes.40}'}},
    page: {max: {value: '{sizes.300}'}},
    listingTitle: {value: '{sizes.11}'},
    // The widest a line of prose runs, in an article and in Preview.
    readableColumn: {value: '{sizes.176}'},
    // The narrowest column an author control takes, which it fills.
    controlColumn: {value: '{sizes.50}'},
    splitColumn: {value: '{sizes.232}'},
    sidebar: {value: '{sizes.sidebarDefault}'},
    'sidebar.min': {value: '{sizes.sidebarMin}'},
    'sidebar.max': {value: '{sizes.sidebarMax}'},
    // How tall a log grows before it scrolls.
    log: {value: '{sizes.60}'},
    // A short badge, as wide as four characters.
    badge: {value: '{sizes.ch400}'},
    // A code gutter's narrowest, so line numbers don't shift the code as they gain a digit.
    gutter: {value: '{sizes.px20}'},
    // The visible window's height, which a phone's browser bars don't overflow.
    fullHeight: {value: '{sizes.dvh100}'},
    // A finger's reach on a coarse pointer. Past WCAG 2.5.8's 24px, as the platform guidelines ask.
    touchTarget: {value: '{sizes.11}'},
    popover: {value: `calc(100vw - ${2 * POPOVER_EDGE_PX}px)`},
    pointerTarget: {value: '{sizes.pointer}'},
    // `mark` stands across the track where the author set the slider.
    slider: {
      thumb: {value: '{sizes.4.4}'},
      track: {value: '{sizes.px4}'},
      mark: {width: {value: '{sizes.px2}'}, height: {value: '{sizes.px12}'}}
    },
    // A calendar day: a comfortable target, shrinking on a narrow phone so seven fit the screen.
    calendarDay: {value: 'min({sizes.9}, calc((100vw - {sizes.12}) / 7 - {spacing.calendar.gap}))'},
    pickerButton: {value: '{sizes.control.sm}'},
    colorArea: {value: 'min({sizes.48}, calc(100vw - {sizes.16}))'},
    colorThumb: {DEFAULT: {value: '{sizes.5}'}, dragged: {value: '{sizes.6}'}},
    hueTrack: {value: '{sizes.5}'},
    // A tab's count stays round from one digit to two.
    tab: {badge: {value: '{sizes.em140}'}},
    // A series' color as a legend or a pill shows it: `stroke` is a short thick line, as a drawn line
    // or arrow is, and `dot` sits beside a pill's words.
    swatch: {stroke: {value: '{sizes.px4}'}, dot: {value: '{sizes.em60}'}}
  },
  spacing: {
    // Room above a page's heading and below its last line.
    page: {
      DEFAULT: {value: '{spacing.4}'},
      top: {value: '{sizes.8}'},
      topNarrow: {value: '{sizes.5}'},
      bottom: {value: '{sizes.16}'},
      gap: {value: '{spacing.6}'}
    },
    pageBar: {
      inline: {value: '{spacing.4}'},
      block: {value: '{spacing.1.6}'},
      gap: {value: '{spacing.2}'},
      groupGap: {value: '{spacing.4}'},
      titleGap: {value: '{spacing.1}'}
    },
    floating: {
      gap: {value: '{spacing.2}'},
      // The shell supplies only a docked sidebar's width. Drawers and peeks leave the window's center.
      mainCenter: {value: 'calc({spacing.pct50} + var(--main-area-start, 0px) / 2)'}
    },
    control: {
      gap: {value: '{spacing.1.5}'},
      inline: {DEFAULT: {value: '{spacing.3}'}, sm: {value: '{spacing.2.4}'}},
      // Room above and below a label that wraps. A one-line label, with its icon, stays inside the height.
      block: {DEFAULT: {value: '{spacing.1.6}'}, sm: {value: '{spacing.1.2}'}}
    },
    underlineOffset: {value: '{spacing.em15}'},
    // The room either side of a code gutter's line numbers.
    gutter: {start: {value: '{spacing.px5}'}, end: {value: '{spacing.px3}'}},
    tooltip: {
      block: {value: '{spacing.1}'},
      inline: {value: '{spacing.2}'},
      shortcut: {value: '{spacing.2}'}
    },
    // `inside` rings a control set in a track, whose ring outside would cross the track's edge.
    focusRing: {
      offset: {value: '{spacing.0.5}'},
      field: {value: '{spacing.px}'},
      inside: {value: 'calc(-1 * {spacing.0.5})'}
    },
    row: {
      gap: {value: '{spacing.2.4}'},
      block: {value: '{spacing.1.8}'},
      inline: {value: '{spacing.2.4}'},
      headingTop: {value: '{spacing.1.2}'},
      headingBottom: {value: '{spacing.1.8}'}
    },
    // An inspected value's rows: between a key and its preview, above and below each, and each level in.
    valueTree: {
      gap: {value: '{spacing.1.6}'},
      block: {value: '{spacing.0.4}'},
      indent: {value: '{spacing.4}'}
    },
    // `snug` gives a calendar's days the room its padding would take.
    popover: {DEFAULT: {value: '{spacing.3}'}, snug: {value: '{spacing.2}'}},
    menu: {DEFAULT: {value: '{spacing.1.5}'}, trailing: {value: '{spacing.3}'}},
    separator: {block: {value: '{spacing.1}'}, inline: {value: '{spacing.1.4}'}},
    field: {gap: {value: '{spacing.1.2}'}, inline: {value: '{spacing.2.4}'}, block: {value: '{spacing.1.8}'}},
    // A single-column form page: its heading, form and links apart, the fields apart, the heading from its
    // line, the links under the form apart on a line and between the lines they wrap onto, and the buttons
    // of a row apart.
    form: {
      column: {value: '{spacing.5}'},
      fields: {value: '{spacing.4}'},
      head: {value: '{spacing.1.6}'},
      links: {value: '{spacing.4}'},
      linkLines: {value: '{spacing.2}'},
      actions: {value: '{spacing.2}'},
      // A short list of points on a form page, such as what is being granted.
      list: {indent: {value: '{spacing.5}'}, gap: {value: '{spacing.1.4}'}}
    },
    // The room between a segmented track's edge and its pill, the same on all four sides.
    segment: {
      inset: {value: '{spacing.0.5}'},
      inline: {value: '{spacing.2}'},
      gap: {value: '{spacing.1.4}'},
      // How far an option's touch area reaches past it, so a finger finds a full target.
      tapOutset: {
        DEFAULT: {value: 'calc(({sizes.control.md} - {sizes.touchTarget}) / 2 - {spacing.segment.inset})'},
        // Sideways too for an option shown as its icon alone, which is narrower than a finger.
        icon: {value: 'calc(({sizes.segment} - {sizes.touchTarget}) / 2)'}
      }
    },
    choice: {gap: {value: '{spacing.2.4}'}},
    switch: {gap: {value: '{spacing.4}'}, inset: {value: '{spacing.0.5}'}},
    searchField: {block: {value: '{spacing.1.2}'}, inline: {value: '{spacing.2.2}'}},
    numberField: {block: {value: '{spacing.0.8}'}, inline: {value: '{spacing.1.6}'}},
    // A typed value's target reaches past its line, so the gap must cover its full touch padding.
    authorControl: {
      name: {value: '{spacing.1}'},
      gap: {value: '{spacing.3}'},
      coarseGap: {value: '{spacing.valueBox.tapBlock}'},
      // A Reset wrapped under typed values clears both their reach and its own finger's reach.
      coarseReset: {
        value: 'calc({spacing.valueBox.tapBlock} + ({sizes.touchTarget} - {sizes.control.sm}) / 2)'
      }
    },
    // `caret` is room after a typed value's last digit, where WebKit otherwise draws its caret over it.
    // `tapBlock` and `tapInline` reach a finger's size past its digits.
    valueBox: {
      caret: {value: '{spacing.px2}'},
      tapBlock: {value: '{spacing.3.6}'},
      tapInline: {value: '{spacing.1.6}'},
      pair: {value: '{spacing.1.6}'}
    },
    pickerField: {
      gap: {value: '{spacing.2}'},
      block: {value: '{spacing.1.4}'},
      inline: {value: '{spacing.2.4}'},
      compact: {value: '{spacing.1}'},
      button: {value: '{spacing.0.8}'},
      segment: {value: '{spacing.0.2}'},
      dash: {value: '{spacing.1.4}'}
    },
    // `gap` is between two days, so neither the picked day's fill nor a focus ring touches the next.
    calendar: {gap: {value: '{spacing.px3}'}, header: {value: '{spacing.1}'}},
    tab: {
      gap: {value: '{spacing.1}'},
      block: {value: '{spacing.1.8}'},
      inline: {value: '{spacing.3}'},
      badgeGap: {value: '{spacing.1.6}'},
      badgeInline: {value: '{spacing.em35}'}
    },
    pills: {
      gap: {value: '{spacing.2}'},
      // Wrapped lines stand a finger's reach apart, so no target overlaps the line above or below.
      coarseRow: {value: 'calc({sizes.touchTarget} - {sizes.control.sm})'},
      swatch: {value: '{spacing.em40}'},
      icon: {value: '{spacing.em37.5}'}
    },
    select: {
      start: {value: '{spacing.2.4}'},
      chevronRoom: {value: '{spacing.7}'},
      chevronInset: {value: '{spacing.2.6}'}
    },
    // `edge` keeps a dialog off the window's edges, and `actionsTop` sets its buttons a little apart.
    dialog: {
      DEFAULT: {value: '{spacing.5}'},
      gap: {value: '{spacing.3}'},
      edge: {value: '{spacing.4}'},
      actions: {value: '{spacing.2}'},
      actionsTop: {value: '{spacing.1}'},
      // The close button stands as far from the header's top as from its end. A finger-sized button
      // grows into that room, so its glyph and the header's height stay put on a coarse pointer.
      close: {
        DEFAULT: {value: '{spacing.3}'},
        coarse: {value: 'calc({spacing.3} - ({sizes.touchTarget} - {sizes.control.md}) / 2)'}
      }
    },
    sheet: {value: '{spacing.3}'},
    sidePanel: {DEFAULT: {value: '{spacing.4}'}, gap: {value: '{spacing.2.4}'}},
    spinner: {value: '{spacing.em40}'},
    chip: {block: {value: '{spacing.0.5}'}, inline: {value: '{spacing.1.5}'}},
    inlineCode: {value: '{spacing.2}'},
    card: {block: {value: '{spacing.3.6}'}, inline: {value: '{spacing.4}'}, gap: {value: '{spacing.1}'}},
    cardGrid: {gap: {value: '{spacing.3}'}},
    // Between author controls, across and down, wider than between a control's name and its field.
    controlGrid: {gap: {value: '{spacing.4}'}},
    notice: {gap: {value: '{spacing.3}'}, block: {value: '{spacing.3}'}, inline: {value: '{spacing.4}'}},
    // `room` is inside the zone's border, `phone` is between its button and its words on a touch screen.
    file: {
      room: {value: '{spacing.3.6}'},
      inline: {value: '{spacing.4}'},
      rowGap: {value: '{spacing.3}'},
      columnGap: {value: '{spacing.3.6}'},
      lines: {value: '{spacing.0.4}'},
      phone: {value: '{spacing.1.6}'},
      actions: {value: '{spacing.2}'}
    }
  },
  borderWidths: {
    control: {DEFAULT: {value: '{borderWidths.1}'}, more: {value: '{borderWidths.2}'}},
    focusRing: {value: '{borderWidths.2}'},
    sidePanel: {value: '{borderWidths.1}'},
    underline: {value: '{borderWidths.2}'},
    chevron: {value: '{borderWidths.1.5}'},
    checkbox: {value: '{borderWidths.1.5}'},
    file: {value: '{borderWidths.1.5}'},
    // The inline-start edge that gives a notice, an error or a note its tone.
    tonedEdge: {value: '{borderWidths.2}'}
  },
  radii: {
    // A control set inside a control, such as a segmented pill, nests in its radius.
    control: {value: '{radii.6}'},
    // Nests in the track's corners.
    segment: {value: 'calc({radii.control} - {spacing.segment.inset})'},
    checkbox: {value: '{radii.4}'},
    numberField: {value: '{radii.5}'},
    tooltip: {value: '{radii.4}'},
    row: {value: '{radii.4}'},
    popover: {value: '{radii.8}'},
    dialog: {value: '{radii.8}'},
    chip: {value: '{radii.4}'},
    notice: {value: '{radii.8}'},
    file: {value: '{radii.10}'},
    // `inner` is a card's body, which meets the curve inside its border.
    card: {
      DEFAULT: {value: '{radii.10}'},
      inner: {value: 'calc({radii.card} - {borderWidths.control})'}
    },
    pill: {value: '{radii.999}'},
    slider: {value: '{radii.4}'},
    valueBox: {value: '{radii.2}'},
    pickerField: {value: '{radii.8}'},
    pickerButton: {value: '{radii.5.6}'},
    dateSegment: {value: '{radii.3.2}'},
    swatch: {value: '{radii.4}'},
    circle: {value: '{radii.half}'}
  },
  shadows: {
    tooltip: {value: '{shadows.md}'},
    popover: {value: '{shadows.lg}'},
    dialog: {value: '{shadows.lg}'},
    switchThumb: {value: '{shadows.sm}'},
    // A chosen pill's hairline and lift. A segment's hairline is inset, so its inset in the track stays
    // even.
    chipPill: {value: computeSchemeModes(ref => `0 0 0 1px ${ref('border')}, {shadows.xs}`, 'none')},
    segmentPill: {value: computeSchemeModes(ref => `inset 0 0 0 1px ${ref('border')}, {shadows.xs}`, 'none')},
    sliderThumb: {value: '{shadows.thumb}'},
    // An edge that shows a white or a black swatch on either scheme.
    swatchEdge: {
      value: computeSchemeModes(
        ref => `inset 0 0 0 1px ${computeMix(ref('text'), SWATCH_EDGE_PERCENT)}`,
        'none'
      )
    },
    colorThumb: {value: '{shadows.darkEdge}'},
    swatchRing: {value: computeSchemeModes(ref => `0 0 0 1px ${ref('page')}`, 'none')},
    halo: {hover: ACCENT_ROLES.haloHover, pressed: ACCENT_ROLES.haloPressed},
    ring: {
      border: {value: computeSchemeModes(ref => `inset 0 0 0 1px ${ref('border')}`, 'none')},
      accent: ACCENT_ROLES.ringAccent
    }
  },
  zIndex: {
    lifted: {value: '{zIndex.1}'},
    stickyHeader: {value: '{zIndex.2}'},
    popup: {value: '{zIndex.10}'},
    statusBar: {DEFAULT: {value: '{zIndex.40}'}, message: {value: '{zIndex.41}'}},
    bar: {value: '{zIndex.50}'},
    panel: {value: '{zIndex.60}'},
    sheet: {value: '{zIndex.60}'},
    earlySheet: {value: '{zIndex.61}'},
    dialog: {value: '{zIndex.100}'}
  },
  // Motion jumps for a reader who asks for less. A delay isn't motion, and a pulse is what a spinner
  // becomes for that reader, so both stay.
  durations: {
    immediate: {value: '{durations.0}'},
    quick: {value: computeMotion('{durations.120}')},
    short: {value: computeMotion('{durations.150}')},
    peekFade: {value: computeMotion('{durations.140}')},
    slide: {value: computeMotion('{durations.180}')},
    tooltip: {value: computeMotion('{durations.120}')},
    dialog: {value: computeMotion('{durations.200}')},
    spin: {value: '{durations.800}'},
    pulse: {value: '{durations.2000}'},
    // How long standalone progress waits, so a quick background task shows nothing.
    appearDelay: {value: '{durations.150}'},
    // A busy sweep's pass across its line, slow enough to stay quiet. It isn't motion a reader asks to
    // keep, so reduced motion swaps the sweep for a tint rather than shortening it.
    sweep: {value: '{durations.2000}'}
  },
  opacity: {
    hidden: {value: '{opacity.0}'},
    visible: {value: '{opacity.100}'},
    nativeInput: {value: '{opacity.0}'},
    // Faint enough that a control that can't act reads so on a touch screen, with no hover to judge by.
    // Forced colors say so with the system's color for it, so nothing fades it further.
    disabled: {value: {base: '{opacity.45}', _highContrast: '{opacity.100}'}},
    busy: {value: '{opacity.60}'},
    // A calendar's day of another month, there to keep the weeks whole.
    outsideMonth: {value: '{opacity.50}'},
    // Code nothing reads, such as an unused import, still legible beside the code around it.
    unused: {value: {base: '{opacity.60}', _highContrast: '{opacity.100}', _moreContrast: '{opacity.100}'}}
  }
});

/**
 * Whole alternative palettes, each set on a page by `data-panda-theme`. `orbit` gives the accent and every
 * role drawn from it the brand's orbit orange, in every mode.
 */
export const themes = {
  orbit: defineThemeContract(computeAccentTheme(ACCENT_ROLES))({
    tokens: {
      colors: {
        orbit: {
          light: computeRawColors(ORBIT_ACCENT.light),
          dark: computeRawColors(ORBIT_ACCENT.dark),
          lightMore: computeRawColors(ORBIT_ACCENT.lightMore),
          darkMore: computeRawColors(ORBIT_ACCENT.darkMore)
        }
      }
    },
    ...computeAccentTheme(computeAccentRoles(computeOrbitRef))
  })
};

/*
 * Helpers.
 */

function computeRawColors(colors: Readonly<Partial<Record<PaletteRole, string>>>) {
  return Object.fromEntries(Object.entries(colors).map(([role, value]) => [role, {value}]));
}

function computeRole(role: PaletteRole, refs: RoleRefs = computeRoleRef) {
  return {value: computeSchemeModes(ref => ref(role), `{colors.system.${FORCED_COLORS[role]}}`, refs)};
}

/** Every color and shadow drawn from the accent, read through `refs`. */
function computeAccentRoles(refs: RoleRefs) {
  return {
    accent: computeRole('accent', refs),
    onAccent: computeRole('onAccent', refs),
    accentHover: {
      value: computeSchemeModes(
        ref => computeMix(ref('accent'), ACCENT_HOVER_PERCENT),
        '{colors.system.canvas}',
        refs
      )
    },
    focusRing: computeRole('accent', refs),
    // A file dragged over the field that takes it.
    dropTint: {
      value: computeSchemeModes(
        ref => computeMix(ref('accent'), DROP_TINT_PERCENT),
        '{colors.system.canvas}',
        refs
      )
    },
    // Selected text. Forced colors give it the system's own selection color.
    selection: {
      value: computeSchemeModes(
        ref => computeMix(ref('accent'), ACCENT_HOVER_PERCENT),
        '{colors.system.highlight}',
        refs
      )
    },
    toggleOnHover: {
      value: computeSchemeModes(
        ref => `color-mix(in srgb, ${ref('accent')}, ${ref('text')} ${TOGGLE_ON_HOVER_PERCENT}%)`,
        '{colors.system.highlight}',
        refs
      )
    },
    calendarPressed: {
      value: computeSchemeModes(
        ref => computeMix(ref('accent'), CALENDAR_PERCENT.pressed),
        '{colors.system.highlight}',
        refs
      )
    },
    calendarBetween: {
      value: computeSchemeModes(
        ref => computeMix(ref('accent'), CALENDAR_PERCENT.between),
        '{colors.system.canvas}',
        refs
      )
    },
    // Forced colors draw the sweep in the system's highlight.
    sweepFaint: {value: computeSweepModes(SWEEP_PERCENT.faint, refs)},
    sweepModerate: {value: computeSweepModes(SWEEP_PERCENT.moderate, refs)},
    sweepPresent: {value: computeSweepModes(SWEEP_PERCENT.present, refs)},
    haloHover: {value: computeHaloModes(HALO_PERCENT.hover, refs)},
    haloPressed: {value: computeHaloModes(HALO_PERCENT.pressed, refs)},
    ringAccent: {value: computeSchemeModes(ref => `inset 0 0 0 2px ${ref('accent')}`, 'none', refs)}
  };
}

/** The accent's roles where `semanticTokens` places them, which is the shape a theme of its own sets. */
function computeAccentTheme(roles: ReturnType<typeof computeAccentRoles>) {
  return {
    semanticTokens: {
      colors: {
        accent: roles.accent,
        onAccent: roles.onAccent,
        accentHover: roles.accentHover,
        focusRing: roles.focusRing,
        dropTint: roles.dropTint,
        selection: roles.selection,
        toggle: {track: {onHover: roles.toggleOnHover}},
        calendar: {pressed: roles.calendarPressed, between: roles.calendarBetween},
        sweep: {faint: roles.sweepFaint, moderate: roles.sweepModerate, present: roles.sweepPresent}
      },
      shadows: {
        halo: {hover: roles.haloHover, pressed: roles.haloPressed},
        ring: {accent: roles.ringAccent}
      }
    }
  };
}

function computeSweepModes(percent: number, refs: RoleRefs) {
  return computeSchemeModes(ref => computeMix(ref('accent'), percent), '{colors.system.highlight}', refs);
}

function computeSchemeModes(
  build: (ref: RoleRef, mode: SchemeMode) => string,
  forced: string,
  refs: RoleRefs = computeRoleRef
) {
  const buildMode = (mode: SchemeMode) => build(refs(mode), mode);
  return computeModes({
    light: buildMode({scheme: 'light', contrast: 'normal'}),
    dark: buildMode({scheme: 'dark', contrast: 'normal'}),
    lightMore: buildMode({scheme: 'light', contrast: 'more'}),
    darkMore: buildMode({scheme: 'dark', contrast: 'more'}),
    forced
  });
}

function computeRoleRef({scheme, contrast}: SchemeMode): RoleRef {
  return role => {
    const hasMore = contrast === 'more' && MORE_CONTRAST[scheme][role] !== undefined;
    return hasMore ? `{colors.${scheme}More.${role}}` : `{colors.${scheme}.${role}}`;
  };
}

/** The orbit theme's own accent and the text on it, and the palette's every other role. */
function computeOrbitRef(mode: SchemeMode): RoleRef {
  const palette = computeRoleRef(mode);
  const variant = mode.contrast === 'more' ? `${mode.scheme}More` : mode.scheme;
  return role =>
    role === 'accent' || role === 'onAccent' ? `{colors.orbit.${variant}.${role}}` : palette(role);
}

/**
 * Each scheme nests its own contrast values, so a pinned
 * scheme's class never outranks a contrast preference.
 */
function computeModes({light, dark, lightMore, darkMore, forced}: ModeValues) {
  const lightModes = {base: light, _moreContrast: lightMore, _highContrast: forced};
  const darkModes = {base: dark, _moreContrast: darkMore, _highContrast: forced};
  return {...lightModes, _osDark: darkModes, _light: lightModes, _dark: darkModes};
}

function computeMix(ink: TokenRef, percent: number): string {
  return `color-mix(in srgb, ${ink} ${percent}%, transparent)`;
}

function computeTintModes(percent: number) {
  return computeSchemeModes(ref => computeTintLayer(ref('text'), percent), 'none');
}

function computeHaloModes(percent: number, refs: RoleRefs) {
  return computeSchemeModes(
    ref => `0 0 0 6px color-mix(in srgb, ${ref('accent')} ${percent}%, transparent), {shadows.thumb}`,
    'none',
    refs
  );
}

function computeTintLayer(toward: TokenRef, percent: number): string {
  const tint = computeMix(toward, percent);
  return `linear-gradient(${tint}, ${tint})`;
}

function computeMotion(duration: TokenRef) {
  return {base: duration, _motionReduce: '{durations.0}'};
}
