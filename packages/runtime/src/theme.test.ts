import {PALETTE} from '@typerionlabs/ui/palette';
import type {ColorScheme} from '@typerionlabs/ui/palette';
import {describe, expect, test} from 'vite-plus/test';

import {INK_COLORS, INK_NAMES, MORE_CONTRAST_INK_COLORS} from '#/theme.ts';

/*
 * Types.
 */

/** Linear-light sRGB, each channel 0 to 1. */
type LinearRgb = readonly [number, number, number];

type Deficiency = 'protanopia' | 'deuteranopia' | 'tritanopia';

type ForcedPalette = {readonly canvas: string; readonly text: string};

type Ink = {readonly name: string; readonly color: LinearRgb};

type InkColors = typeof INK_COLORS;

/*
 * Constants.
 */

/** A view's text is `CanvasText`, black or white by theme. Inks share the picture with it. */
const TEXT_COLOR: Readonly<Record<ColorScheme, string>> = {light: '#000000', dark: '#ffffff'};

/** Each set, with the contrast its legend text meets: WCAG AA, and AAA for more contrast. */
const INK_SETS: readonly {
  readonly label: string;
  readonly colors: InkColors;
  readonly minContrast: number;
}[] = [
  {label: 'inks', colors: INK_COLORS, minContrast: 4.5},
  {label: 'more-contrast inks', colors: MORE_CONTRAST_INK_COLORS, minContrast: 7}
];

/** Comfortably past the 10 or so CIE76 at which two colors read as one. */
const MIN_DISTANCE_COMMON = 20;

/** Tritanopia is rare enough that the palette is only kept from collapsing under it. */
const MIN_DISTANCE_TRITAN = 8;

const SCHEMES: readonly ColorScheme[] = ['light', 'dark'];

/** WCAG's minimum for graphics. */
const MIN_GRAPHIC_CONTRAST = 3;

/**
 * Common forced palettes, each under the ink set its lightness picks: plain white and black, and
 * Windows 11's Desert, Aquatic and Dusk contrast themes.
 */
const FORCED_PALETTES: Readonly<Record<ColorScheme, readonly ForcedPalette[]>> = {
  light: [
    {canvas: '#ffffff', text: '#000000'},
    {canvas: '#fffaef', text: '#3d3d3d'}
  ],
  dark: [
    {canvas: '#000000', text: '#ffffff'},
    {canvas: '#202020', text: '#ffffff'},
    {canvas: '#2d3236', text: '#ffffff'}
  ]
};

/** Forced colors give grey the system's own neutral, so only the hues keep their inks there. */
const FORCED_INKS = INK_NAMES.filter(name => name !== 'grey');

/** Machado, Oliveira and Fernandes (2009), full severity, applied in linear RGB. */
const DEFICIENCY_MATRICES: Readonly<Record<Deficiency, readonly LinearRgb[]>> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998]
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881]
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039]
  ]
};

/** D65 white, for the Lab conversion. */
const WHITE = {x: 0.95047, y: 1, z: 1.08883};

/*
 * Tests.
 */

describe.each(INK_SETS)('the $label', ({colors, minContrast}) => {
  for (const scheme of SCHEMES) {
    const page = hexToLinearRgb(PALETTE[scheme].page);

    test(`meet ${minContrast}:1 against the ${scheme} page`, () => {
      for (const name of INK_NAMES) {
        const ratio = computeContrastRatio(hexToLinearRgb(colors[name][scheme]), page);
        expect(ratio, `${name} on the ${scheme} page`).toBeGreaterThanOrEqual(minContrast);
      }
    });

    test(`stay apart from each other and the ${scheme} text, with typical vision and the common deficiencies`, () => {
      for (const deficiency of [undefined, 'protanopia', 'deuteranopia'] as const) {
        const closest = computeClosestPair(readInks(colors, scheme), deficiency);
        expect(
          closest.distance,
          `${closest.pair} under ${deficiency ?? 'typical vision'}`
        ).toBeGreaterThanOrEqual(MIN_DISTANCE_COMMON);
      }
    });

    test(`don't collapse in ${scheme} under tritanopia`, () => {
      const closest = computeClosestPair(readInks(colors, scheme), 'tritanopia');
      expect(closest.distance, closest.pair).toBeGreaterThanOrEqual(MIN_DISTANCE_TRITAN);
    });
  }
});

describe('the inks under forced colors', () => {
  for (const scheme of SCHEMES) {
    test(`stand out as marks on the ${scheme} forced palettes, apart from their text`, () => {
      for (const palette of FORCED_PALETTES[scheme]) {
        for (const name of FORCED_INKS) {
          const ink = hexToLinearRgb(INK_COLORS[name][scheme]);
          const ratio = computeContrastRatio(ink, hexToLinearRgb(palette.canvas));
          expect(ratio, `${name} on ${palette.canvas}`).toBeGreaterThanOrEqual(MIN_GRAPHIC_CONTRAST);
        }
        const inks = [
          ...FORCED_INKS.map(name => ({name, color: hexToLinearRgb(INK_COLORS[name][scheme])})),
          {name: 'text', color: hexToLinearRgb(palette.text)}
        ];
        for (const deficiency of [undefined, 'protanopia', 'deuteranopia'] as const) {
          const closest = computeClosestPair(inks, deficiency);
          expect(closest.distance, `${closest.pair} on ${palette.canvas}`).toBeGreaterThanOrEqual(
            MIN_DISTANCE_COMMON
          );
        }
      }
    });
  }
});

/*
 * Helpers.
 */

function readInks(colors: InkColors, scheme: ColorScheme): readonly Ink[] {
  return [
    ...INK_NAMES.map(name => ({name, color: hexToLinearRgb(colors[name][scheme])})),
    {name: 'text', color: hexToLinearRgb(TEXT_COLOR[scheme])}
  ];
}

function computeClosestPair(
  inks: readonly Ink[],
  deficiency: Deficiency | undefined
): {readonly distance: number; readonly pair: string} {
  const seen = inks.map(ink => ({
    name: ink.name,
    color: deficiency === undefined ? ink.color : simulateDeficiency(ink.color, deficiency)
  }));
  const pairs = seen.flatMap((first, index) =>
    seen.slice(index + 1).map(second => ({
      distance: computeColorDistance(first.color, second.color),
      pair: `${first.name}/${second.name}`
    }))
  );
  return pairs.reduce((closest, candidate) => (candidate.distance < closest.distance ? candidate : closest));
}

function hexToLinearRgb(hex: string): LinearRgb {
  const channels = hex.match(/[0-9a-f]{2}/gi);
  if (channels?.length !== 3) {
    throw new Error(`"${hex}" isn't a six-digit hex color.`);
  }
  const [red, green, blue] = channels.map(channel => toLinear(Number.parseInt(channel, 16) / 255));
  return [red ?? 0, green ?? 0, blue ?? 0];
}

function computeContrastRatio(first: LinearRgb, second: LinearRgb): number {
  const [brighter = 0, darker = 0] = [computeLuminance(first), computeLuminance(second)].toSorted(
    (a, b) => b - a
  );
  return (brighter + 0.05) / (darker + 0.05);
}

function simulateDeficiency(color: LinearRgb, deficiency: Deficiency): LinearRgb {
  const [row0, row1, row2] = DEFICIENCY_MATRICES[deficiency].map(
    row => row[0] * color[0] + row[1] * color[1] + row[2] * color[2]
  );
  return [row0 ?? 0, row1 ?? 0, row2 ?? 0];
}

/** CIE76 distance in Lab. */
function computeColorDistance(first: LinearRgb, second: LinearRgb): number {
  const p = toLab(first);
  const q = toLab(second);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function computeLuminance(color: LinearRgb): number {
  return 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
}

function toLab(color: LinearRgb): readonly [number, number, number] {
  // A simulated color can land just outside the gamut, and Lab wants it clamped.
  const [r = 0, g = 0, b = 0] = color.map(channel => Math.min(1, Math.max(0, channel)));
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / WHITE.x;
  const y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / WHITE.y;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / WHITE.z;
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
