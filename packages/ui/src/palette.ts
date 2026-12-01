/*
 * The design system's colors as plain data, for whatever can't read its CSS variables,
 * such as a cell's frame or a `theme-color` meta tag. The tokens are built from it, so the page and
 * anything drawn from this data can't drift apart.
 */

/*
 * Types.
 */

export type ColorScheme = 'light' | 'dark';

export type PaletteRole =
  | 'page'
  | 'surface'
  | 'raised'
  | 'border'
  | 'text'
  | 'textMuted'
  | 'accent'
  | 'onAccent'
  | 'codeBg'
  | 'codeText'
  | 'success'
  | 'warning'
  | 'danger'
  | 'syntaxKeyword'
  | 'syntaxString'
  | 'syntaxNumber'
  | 'syntaxComment'
  | 'syntaxType'
  | 'syntaxFunction'
  | 'syntaxPunctuation'
  | 'brandPillar'
  | 'brandSatellite'
  | 'brandOrbit';

/*
 * Constants.
 */

export const PALETTE: Readonly<Record<ColorScheme, Readonly<Record<PaletteRole, string>>>> = {
  light: {
    page: '#f3f5f9',
    surface: '#ffffff',
    // What sits raised on a tinted track, such as a segmented control's chosen option.
    raised: '#ffffff',
    border: '#d3dae6',
    text: '#0f1521',
    textMuted: '#556073',
    // Darker than the dark accent, so accent text keeps 4.5:1 on white.
    accent: '#0877ab',
    onAccent: '#f3f5f9',
    codeBg: '#eef1f6',
    codeText: '#1b2330',
    success: '#1d7a35',
    warning: '#8a5d00',
    // Dark enough that an error keeps 4.5:1 on its red tint, even nested in an error callout's own.
    danger: '#b42318',
    syntaxKeyword: '#a3226e',
    syntaxString: '#2f7a12',
    syntaxNumber: '#955800',
    syntaxComment: '#5c6577',
    syntaxType: '#066a97',
    syntaxFunction: '#3451c4',
    syntaxPunctuation: '#556073',
    brandPillar: '#19304d',
    brandSatellite: '#19304d',
    brandOrbit: '#f0ab75'
  },
  dark: {
    page: '#0b0e14',
    surface: '#141a26',
    // Lighter than any surface with a tint over it, as a raised thing is in the dark.
    raised: '#384560',
    border: '#232c3d',
    text: '#e6ebf5',
    textMuted: '#8b96ab',
    accent: '#5ac8fa',
    onAccent: '#0b0e14',
    codeBg: '#0f141e',
    codeText: '#d7deeb',
    success: '#4cd964',
    warning: '#ffd60a',
    danger: '#ff6961',
    syntaxKeyword: '#ff7ab2',
    syntaxString: '#a5e075',
    syntaxNumber: '#f8c555',
    syntaxComment: '#7c89a2',
    syntaxType: '#5ac8fa',
    syntaxFunction: '#8fb3ff',
    syntaxPunctuation: '#8b96ab',
    // Dark mode tunes the mark to the app: the pillar takes the accent and the satellites the text ink.
    brandPillar: '#5ac8fa',
    brandSatellite: '#e6ebf5',
    brandOrbit: '#f0ab75'
  }
};

/**
 * The roles that change under a "more contrast" preference:
 * text reaches 7:1 (WCAG AAA) and borders read at a glance.
 */
export const MORE_CONTRAST: Readonly<Record<ColorScheme, Readonly<Partial<Record<PaletteRole, string>>>>> = {
  light: {
    border: '#556073',
    textMuted: '#0f1521',
    accent: '#065980',
    success: '#17602a',
    warning: '#714c00',
    danger: '#a01f15',
    syntaxKeyword: '#941f64',
    syntaxString: '#245d0e',
    syntaxNumber: '#764600',
    syntaxComment: '#4a515f',
    syntaxType: '#05567a',
    syntaxFunction: '#2e47ac',
    syntaxPunctuation: '#475161'
  },
  dark: {
    border: '#8b96ab',
    textMuted: '#e6ebf5',
    danger: '#ff7e77',
    syntaxComment: '#96a1b5',
    syntaxPunctuation: '#97a1b3'
  }
};

/**
 * The orbit theme's accent: the brand's orbit orange, for a site that sets itself apart within the same
 * product. Each value keeps the contrast the default accent keeps in its mode.
 */
export const ORBIT_ACCENT: Readonly<
  Record<'light' | 'dark' | 'lightMore' | 'darkMore', Readonly<Record<'accent' | 'onAccent', string>>>
> = {
  light: {accent: '#a3541c', onAccent: '#f3f5f9'},
  dark: {accent: '#f0ab75', onAccent: '#0b0e14'},
  lightMore: {accent: '#7f3f14', onAccent: '#f3f5f9'},
  darkMore: {accent: '#f0ab75', onAccent: '#0b0e14'}
};
