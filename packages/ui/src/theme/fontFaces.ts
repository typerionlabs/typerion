/*
 * Each web font has system fallbacks scaled by average advance width, with matching vertical metrics.
 * Individual words still differ in width. Optional loading keeps late fonts from reflowing headings,
 * and the fixed wordmark reserves its own glyph advances.
 * Display text takes each character Michroma lacks, or draws as other text, from the body face.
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

type WebFamily = typeof BODY_FAMILY | typeof DISPLAY_FAMILY;

type WebFace = {readonly file: string; readonly weight: FontWeight; readonly metrics: FontMetrics};

/** An inclusive span of code points. */
export type CodePointRange = readonly [first: number, last: number];

// A system font's face at a weight: its local names, and its average letter's width in its own units.
type SystemFace = {readonly localNames: readonly string[]; readonly xWidthAvg: number};

type SystemFont = {
  readonly name: string;
  readonly unitsPerEm: number;
  readonly faces: Readonly<Record<FontWeight, SystemFace>>;
};

// One rule, named by type alone, so whatever reads the font stacks never loads Panda.
type FaceRule = Exclude<Parameters<typeof defineGlobalFontface>[0][string], readonly unknown[]>;

/*
 * Constants.
 */

/** Where an app resolves the font files from: this package's `fonts` export. */
const FONTS_URL = '@typerionlabs/ui/fonts';

const BODY_FAMILY = 'Typerion Sans';

const DISPLAY_FAMILY = 'Michroma';

/** The body face's glyphs for the characters display text takes from it. */
const DISPLAY_SUPPLEMENT_FAMILY = 'Michroma Supplement';

/**
 * The characters each family's files map to a glyph, as `pyftsubset` left them. A test reads every
 * file's `cmap` against these, so a new subset can't change them unnoticed.
 */
const FILE_CHARACTERS: Readonly<Record<WebFamily, string>> = {
  [BODY_FAMILY]:
    'U+0020-007E, U+00A0-00A3, U+00A5, U+00A7-00AB, U+00AD-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+0374-0375, U+037A, U+037E, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03D1, U+03D5, U+03D7, U+03D9, U+03DB, U+03DD, U+03E1, U+03F4, U+03F7-03F8, U+2009-200A, U+2010-2011, U+2013-2014, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2039-203A, U+203D, U+2044, U+2070-2071, U+2074-2089, U+20AC, U+2122, U+2190-2194, U+2196-2199, U+2206, U+2212, U+2260',
  [DISPLAY_FAMILY]:
    'U+0020-007E, U+00A0-00AC, U+00AE-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+2013-2014, U+2018-201A, U+201C-201E, U+2022, U+2026, U+2039-203A, U+2044, U+20AC, U+2122, U+2212'
};

/**
 * Michroma glyphs that read as other text: `%` as "o/o", `¢` as "c", `°` as an "o" low on the line,
 * each of `¼ ½ ¾` as a full-size "1/2", so "1½" reads "11/2", and `€` as "O".
 */
const MISREAD_DISPLAY_CHARACTERS = 'U+0025, U+00A2, U+00B0, U+00BC-00BE, U+20AC';

/** Every code point, for what neither web font draws. */
const ALL_CODE_POINTS: readonly CodePointRange[] = [[0, 0x10ffff]];

/**
 * Each file's metrics, read from the files in `fonts/` by `@capsizecss/unpack`. A font file that
 * changes needs them read again, or its fallbacks stop matching it.
 */
const WEB_FACES: Readonly<Record<WebFamily, readonly WebFace[]>> = {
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

/** What Michroma's face draws: its file's characters, less those it draws as other text. */
const DISPLAY_RANGES = subtractRanges(
  parseRanges(FILE_CHARACTERS[DISPLAY_FAMILY]),
  parseRanges(MISREAD_DISPLAY_CHARACTERS)
);

/** What display text takes from the body face's own files. */
const SUPPLEMENT_FILE_RANGES = subtractRanges(parseRanges(FILE_CHARACTERS[BODY_FAMILY]), DISPLAY_RANGES);

/**
 * What display text may take from the body face's system fallbacks: everything Michroma doesn't draw.
 * The body's own files are tried first for what they draw.
 */
const SUPPLEMENT_SYSTEM_RANGES = subtractRanges(ALL_CODE_POINTS, DISPLAY_RANGES);

/**
 * `display` (Michroma) is for titles and headings, at weight 400 only. `body` (Typerion Sans) is for
 * running text and every number, since Michroma has no tabular figures. `mono` is for code and cell
 * names. Each web font's stack names its fallbacks next, then the system's own font for a device that
 * has none of them. Display's supplement comes before its fallbacks, and draws only what Michroma
 * doesn't, so a heading shows each such character as body text would.
 */
export const FONT_STACKS: {readonly body: string; readonly display: string; readonly mono: string} = {
  body: computeStack([BODY_FAMILY], BODY_FAMILY),
  display: computeStack([DISPLAY_FAMILY, DISPLAY_SUPPLEMENT_FAMILY], DISPLAY_FAMILY),
  mono: "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace"
};

/**
 * Every face the design system declares, by family. Web fonts use `optional` display, so a late font
 * never reflows the page: a fast connection paints in the fonts at once, and a slow one keeps the
 * fallback for that page and has the fonts cached for the next.
 */
export const FONT_FACES: Parameters<typeof defineGlobalFontface>[0] = Object.fromEntries([
  [BODY_FAMILY, WEB_FACES[BODY_FAMILY].map(face => computeWebFace(face))],
  [
    DISPLAY_FAMILY,
    WEB_FACES[DISPLAY_FAMILY].map(face => ({
      ...computeWebFace(face),
      unicodeRange: formatRanges(DISPLAY_RANGES)
    }))
  ],
  [DISPLAY_SUPPLEMENT_FAMILY, computeSupplementFaces()],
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

/**
 * Each web face the design system declares, by its family, weight and file in `fonts/`, with the
 * characters its file draws as `unicode-range` text.
 */
export function listWebFaces(): readonly {
  readonly family: string;
  readonly weight: number;
  readonly file: string;
  readonly characters: string;
}[] {
  return ([BODY_FAMILY, DISPLAY_FAMILY] as const).flatMap(family =>
    WEB_FACES[family].map(({weight, file}) => ({family, weight, file, characters: FILE_CHARACTERS[family]}))
  );
}

/** Reads `unicode-range` text, such as `U+0020-007E, U+00A0`, as ranges in its own order. */
export function parseRanges(text: string): readonly CodePointRange[] {
  return text.split(',').map(part => {
    const [first = '', last = first] = part.trim().replace(/^U\+/i, '').split('-');
    return [Number.parseInt(first, 16), Number.parseInt(last, 16)] as const;
  });
}

/**
 * The body face's files and system fallbacks, each limited to what display text takes from it. Their
 * ascent and descent fit within Michroma's, so a borrowed character leaves a heading's line as tall.
 * Where faces' ranges overlap, the last declared is tried first: the files, then Arial, then Roboto,
 * as in the body's stack.
 */
function computeSupplementFaces(): FaceRule[] {
  const bodyFaces = WEB_FACES[BODY_FAMILY];
  const fileFaces = bodyFaces.map(face => ({
    ...computeWebFace(face),
    unicodeRange: formatRanges(SUPPLEMENT_FILE_RANGES)
  }));
  const systemFaces = SYSTEM_FONTS.toReversed().flatMap(system =>
    bodyFaces.map(face => ({
      ...computeFallbackFace(face, system),
      unicodeRange: formatRanges(SUPPLEMENT_SYSTEM_RANGES)
    }))
  );
  return [...systemFaces, ...fileFaces];
}

function computeStack(families: readonly string[], fallbackFor: string): string {
  const fallbacks = SYSTEM_FONTS.map(system => `'${computeFallbackFamily(fallbackFor, system)}'`);
  return [...families.map(family => `'${family}'`), ...fallbacks, 'system-ui', 'sans-serif'].join(', ');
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

/** `ranges` less every code point in `cut`. */
function subtractRanges(
  ranges: readonly CodePointRange[],
  cut: readonly CodePointRange[]
): readonly CodePointRange[] {
  return cut.reduce<readonly CodePointRange[]>(
    (kept, [cutFirst, cutLast]) =>
      kept.flatMap(([first, last]): CodePointRange[] => {
        if (cutLast < first || cutFirst > last) {
          return [[first, last]];
        }
        return [
          ...(cutFirst > first ? [[first, cutFirst - 1] as const] : []),
          ...(cutLast < last ? [[cutLast + 1, last] as const] : [])
        ];
      }),
    ranges
  );
}

function formatRanges(ranges: readonly CodePointRange[]): string {
  const formatCodePoint = (codePoint: number) => codePoint.toString(16).toUpperCase().padStart(4, '0');
  return ranges
    .map(([first, last]) =>
      first === last ? `U+${formatCodePoint(first)}` : `U+${formatCodePoint(first)}-${formatCodePoint(last)}`
    )
    .join(', ');
}
