/*
 * What frames draw with that the design system doesn't own: inks, default chart colors and the chart
 * font. Plain data, so frames, a Worker and the editor page read the same values.
 */

/*
 * Types.
 */

export type InkName = (typeof INK_NAMES)[number];

export type ChartFontFace = {readonly weight: '400' | '600'; readonly path: string};

/*
 * Constants.
 */

/**
 * Authors pick an ink by name and the frame resolves it per theme, so notebook code never holds a hex
 * value. The names are hues, not roles: the notebook's legend says what each stands for.
 */
export const INK_NAMES = ['grey', 'blue', 'orange', 'green', 'red', 'violet'] as const;

/**
 * Each ink meets 4.5:1 against its theme's page and stays at least 20 ΔE from every other ink and from
 * the text, under typical vision, protanopia and deuteranopia. The unit test holds those numbers.
 */
export const INK_COLORS: Readonly<Record<InkName, {readonly light: string; readonly dark: string}>> = {
  grey: {light: '#61656c', dark: '#a4a9ae'},
  blue: {light: '#2963ca', dark: '#81c2fd'},
  orange: {light: '#ab5a02', dark: '#fe9b0a'},
  green: {light: '#327d4a', dark: '#6aec9c'},
  red: {light: '#862a11', dark: '#f45647'},
  violet: {light: '#6c4587', dark: '#9279fb'}
};

/**
 * The inks for a reader who asks for more contrast: each meets 7:1 against its theme's page, and keeps
 * the same 20 ΔE apart as `INK_COLORS`. 7:1 leaves the light inks only the darkest third of lightness,
 * so its orange reads as a deep brown.
 */
export const MORE_CONTRAST_INK_COLORS: Readonly<
  Record<InkName, {readonly light: string; readonly dark: string}>
> = {
  grey: {light: '#2d373c', dark: '#96a0a5'},
  blue: {light: '#1e3273', dark: '#37a0ff'},
  orange: {light: '#411900', dark: '#dc9b19'},
  green: {light: '#375a3c', dark: '#00f0af'},
  red: {light: '#aa0000', dark: '#dc876e'},
  violet: {light: '#6e05c8', dark: '#d2beff'}
};

/**
 * Vega's `tableau10`, the same in both themes. A series,
 * category or mark that maps nothing takes them in order.
 */
export const CATEGORY_COLORS = [
  '#4c78a8',
  '#f58518',
  '#e45756',
  '#72b7b2',
  '#54a24b',
  '#eeca3b',
  '#b279a2',
  '#ff9da6',
  '#9d755d',
  '#bab0ac'
] as const;

/** Orange against blue keeps a waterfall's rises and falls distinct without red/green vision. */
export const STEP_COLORS = {
  rise: CATEGORY_COLORS[1],
  fall: CATEGORY_COLORS[0],
  total: CATEGORY_COLORS[9]
} as const;

/**
 * A continuous fill takes this scale, such as a heat map's, low to high: viridis, at nine even stops,
 * which reads in light and dark and to a reader who can't tell red from green. It is Matplotlib's own
 * default colormap, which keeps it whole.
 */
export const SEQUENTIAL_COLORS = [
  '#440154',
  '#472d7b',
  '#3b528b',
  '#2c728e',
  '#21908c',
  '#27ad81',
  '#5dc863',
  '#aadc32',
  '#fde725'
] as const;

export const CHART_FONT_FAMILY = 'Typerion Sans';

/**
 * A script the chart font lacks, such as CJK, falls to Helvetica or Arial, which measure the same
 * wherever a chart is measured, then to the system's own.
 */
export const CHART_FONT_STACK = `'${CHART_FONT_FAMILY}', Helvetica, Arial, sans-serif`;

/**
 * A sandbox serves each file at its path, so the page and its
 * frames share one copy. A bold word draws in the semibold.
 */
export const CHART_FONT_FACES: readonly ChartFontFace[] = [
  {weight: '400', path: '/fonts/typerion-sans-latin-400.woff2'},
  {weight: '600', path: '/fonts/typerion-sans-latin-600.woff2'}
];

/*
 * Helpers.
 */

export function checkIsInkName(value: unknown): value is InkName {
  return typeof value === 'string' && (INK_NAMES as readonly string[]).includes(value);
}
