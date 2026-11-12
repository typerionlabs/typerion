/*
 * The design system's font faces: each web font, and a fallback per system font sized to match it, so a
 * line of text takes the same width and height whether the web font has landed or not. A late font then
 * swaps in without moving anything. The technique is the one web.dev describes and Next.js and Capsize
 * apply to their fonts.
 */

import type {defineGlobalFontface} from '@pandacss/dev';

/*
 * Types.
 */

// What a font's outlines take up, in its own units.
type FontMetrics = {
  readonly ascent: number;
  readonly descent: number;
  readonly lineGap: number;
  readonly unitsPerEm: number;
  readonly xWidthAvg: number;
};

type FontWeight = 400 | 600;

type WebFace = {readonly file: string; readonly weight: FontWeight; readonly metrics: FontMetrics};

// A system font's face at a weight: its local names, and its average letter's width in its own units.
type SystemFace = {readonly localNames: readonly string[]; readonly xWidthAvg: number};

type SystemFont = {
  readonly name: string;
  readonly unitsPerEm: number;
  readonly faces: Readonly<Record<FontWeight, SystemFace>>;
};

// Named by type alone, so whatever reads the font stacks never loads Panda.
type FaceRule = Parameters<typeof defineGlobalFontface>[0][string];

/*
 * Constants.
 */

/** Where an app resolves the font files from: this package's `fonts` export. */
const FONTS_URL = '@typerionlabs/ui/fonts';

const BODY_FAMILY = 'Typerion Sans';

const DISPLAY_FAMILY = 'Michroma';

/**
 * Each file's metrics, read from the files in `fonts/` by `@capsizecss/unpack`. A font file that
 * changes needs them read again, or its fallbacks stop matching it.
 */
const WEB_FACES: Readonly<Record<string, readonly WebFace[]>> = {
  [BODY_FAMILY]: [
    {
      file: 'typerion-sans-latin-400.woff2',
      weight: 400,
      metrics: {ascent: 960, descent: -240, lineGap: 0, unitsPerEm: 1000, xWidthAvg: 491}
    },
    {
      file: 'typerion-sans-latin-600.woff2',
      weight: 600,
      metrics: {ascent: 960, descent: -240, lineGap: 0, unitsPerEm: 1000, xWidthAvg: 505}
    }
  ],
  [DISPLAY_FAMILY]: [
    {
      file: 'michroma-latin-400.woff2',
      weight: 400,
      metrics: {ascent: 2368, descent: -544, lineGap: 0, unitsPerEm: 2048, xWidthAvg: 1293}
    }
  ]
};

/**
 * The system fonts a fallback is made from: Arial on Windows, macOS and iOS, Liberation Sans in Arial's
 * place on Linux, and Roboto on Android. A device without one skips its face. Liberation Sans shares
 * Arial's letter widths, so one size fits both. Each weight is sized by its own width, since a bold face
 * is wider.
 * The widths are `@capsizecss/unpack`'s, read from macOS's Arial and Google Fonts' Roboto.
 */
const SYSTEM_FONTS: readonly SystemFont[] = [
  {
    name: 'Arial',
    unitsPerEm: 2048,
    faces: {
      400: {localNames: ['Arial', 'ArialMT', 'Liberation Sans', 'LiberationSans'], xWidthAvg: 913},
      600: {
        localNames: ['Arial Bold', 'Arial-BoldMT', 'Liberation Sans Bold', 'LiberationSans-Bold'],
        xWidthAvg: 983
      }
    }
  },
  {
    name: 'Roboto',
    unitsPerEm: 2048,
    faces: {
      400: {localNames: ['Roboto Regular', 'Roboto-Regular'], xWidthAvg: 911},
      600: {localNames: ['Roboto Bold', 'Roboto-Bold'], xWidthAvg: 926}
    }
  }
];

/**
 * `display` (Michroma) is for titles and headings, at weight 400 only. `body` (Typerion Sans) is for
 * running text and every number, since Michroma has no tabular figures. `mono` is for code and cell
 * names. Each web font's stack names its fallbacks next, then the system's own font for a device that
 * has none of them.
 */
export const FONT_STACKS: {readonly body: string; readonly display: string; readonly mono: string} = {
  body: computeStack(BODY_FAMILY),
  display: computeStack(DISPLAY_FAMILY),
  mono: "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace"
};

/**
 * Every face the design system declares, by family. Web fonts use `optional` display, so a late font
 * never reflows the page: a fast connection paints in the fonts at once, and a slow one keeps the
 * fallback for that page and has the fonts cached for the next.
 */
export const FONT_FACES: Parameters<typeof defineGlobalFontface>[0] = Object.fromEntries([
  ...Object.entries(WEB_FACES).map(([family, faces]) => [family, faces.map(computeWebFace)]),
  ...Object.entries(WEB_FACES).flatMap(([family, faces]) =>
    SYSTEM_FONTS.map(system => [
      computeFallbackFamily(family, system),
      faces.map(face => computeFallbackFace(face, system))
    ])
  )
]);

/*
 * Helpers.
 */

/** Each web face the design system declares, by its family, weight and file in `fonts/`. */
export function listWebFaces(): readonly {
  readonly family: string;
  readonly weight: number;
  readonly file: string;
}[] {
  return Object.entries(WEB_FACES).flatMap(([family, faces]) =>
    faces.map(({weight, file}) => ({family, weight, file}))
  );
}

function computeStack(family: string): string {
  const fallbacks = SYSTEM_FONTS.map(system => `'${computeFallbackFamily(family, system)}'`);
  return [`'${family}'`, ...fallbacks, 'system-ui', 'sans-serif'].join(', ');
}

function computeFallbackFamily(family: string, system: SystemFont): string {
  return `${family} Fallback ${system.name}`;
}

function computeWebFace({file, weight}: WebFace): FaceRule {
  return {
    src: `url('${FONTS_URL}/${file}') format('woff2')`,
    fontWeight: weight,
    fontStyle: 'normal',
    fontDisplay: 'optional'
  };
}

/**
 * `system` scaled so its average letter is as wide as `face`'s, with `face`'s ascent, descent and line
 * gap. Size adjust scales the overrides too, so each is divided by it.
 */
function computeFallbackFace({weight, metrics}: WebFace, system: SystemFont): FaceRule {
  const {localNames, xWidthAvg} = system.faces[weight];
  const sizeAdjust = metrics.xWidthAvg / metrics.unitsPerEm / (xWidthAvg / system.unitsPerEm);
  const toPercent = (value: number) => `${((value / metrics.unitsPerEm / sizeAdjust) * 100).toFixed(4)}%`;
  return {
    src: localNames.map(name => `local('${name}')`).join(', '),
    fontWeight: weight,
    fontStyle: 'normal',
    sizeAdjust: `${(sizeAdjust * 100).toFixed(4)}%`,
    ascentOverride: toPercent(metrics.ascent),
    descentOverride: toPercent(Math.abs(metrics.descent)),
    lineGapOverride: toPercent(metrics.lineGap)
  };
}
