import {describe, expect, test} from 'vitest';

import {MORE_CONTRAST, PALETTE} from '#/palette.ts';
import type {ColorScheme, PaletteRole} from '#/palette.ts';
import {FILLED_ACTIVE_DARK_INK, FILLED_SHADE, FILLED_TINT_PERCENT} from '#/theme/tints.ts';

/*
 * Types.
 */

/** Linear-light sRGB, each channel 0 to 1. */
type LinearRgb = readonly [number, number, number];

/*
 * Constants.
 */

/** CIE76 distance a hovered fill moves from its rest, enough to read as a change at a glance. */
const MIN_HOVER_DISTANCE = 6;

/** CIE76 distance a pressed fill moves past a hovered one. */
const MIN_PRESS_STEP = 2;

/** WCAG's AA minimum for text. */
const AA_CONTRAST = 4.5;

/** WCAG's AAA minimum for text, which a reader who asks for more contrast gets. */
const AAA_CONTRAST = 7;

const SCHEMES: readonly ColorScheme[] = ['light', 'dark'];

/** Each text role, and the backgrounds it sits on. */
const TEXT_ON: readonly (readonly [PaletteRole, readonly PaletteRole[]])[] = [
  ['text', ['page', 'surface']],
  ['textMuted', ['page', 'surface']],
  ['accent', ['page', 'surface']],
  ['success', ['page', 'surface']],
  ['warning', ['page', 'surface']],
  ['danger', ['page', 'surface']],
  ['onAccent', ['accent']],
  ['codeText', ['codeBg']],
  ['syntaxKeyword', ['codeBg']],
  ['syntaxString', ['codeBg']],
  ['syntaxNumber', ['codeBg']],
  ['syntaxComment', ['codeBg']],
  ['syntaxType', ['codeBg']],
  ['syntaxFunction', ['codeBg']],
  ['syntaxPunctuation', ['codeBg']]
];

/** D65 white, for the Lab conversion. */
const WHITE = {x: 0.95047, y: 1, z: 1.08883};

/*
 * Tests.
 */

describe('a filled control', () => {
  for (const scheme of SCHEMES) {
    for (const contrast of ['normal', 'more'] as const) {
      const colors = contrast === 'more' ? {...PALETTE[scheme], ...MORE_CONTRAST[scheme]} : PALETTE[scheme];
      for (const fill of ['accent', 'danger'] as const) {
        if (contrast === 'normal') {
          test(`reads as hovered and pressed in ${fill} on ${scheme}, with its text past AA`, () => {
            const shade = colors[FILLED_SHADE[scheme]];
            const rest = hexToLinearRgb(colors[fill]);
            const hovered = hexToLinearRgb(mixColors(colors[fill], shade, FILLED_TINT_PERCENT.hover));
            const pressed = hexToLinearRgb(mixColors(colors[fill], shade, FILLED_TINT_PERCENT.pressed));
            const text = hexToLinearRgb(colors.onAccent);

            expect(computeColorDistance(rest, hovered)).toBeGreaterThanOrEqual(MIN_HOVER_DISTANCE);
            expect(
              computeColorDistance(rest, pressed) - computeColorDistance(rest, hovered)
            ).toBeGreaterThanOrEqual(MIN_PRESS_STEP);
            for (const face of [rest, hovered, pressed]) {
              expect(computeContrastRatio(face, text)).toBeGreaterThanOrEqual(AA_CONTRAST);
            }
          });
        }
        test(`active-hovered ${fill} stays distinct and readable on ${scheme} with ${contrast} contrast`, () => {
          const shade = colors[FILLED_SHADE[scheme]];
          const pressed = hexToLinearRgb(mixColors(colors[fill], shade, FILLED_TINT_PERCENT.pressed));
          const activeHovered = hexToLinearRgb(
            mixColors(colors[fill], shade, FILLED_TINT_PERCENT.activeHover[scheme][contrast])
          );
          const activeText = hexToLinearRgb(scheme === 'dark' ? FILLED_ACTIVE_DARK_INK : colors.onAccent);

          expect(computeColorDistance(pressed, activeHovered)).toBeGreaterThanOrEqual(MIN_PRESS_STEP);
          expect(computeContrastRatio(activeHovered, activeText)).toBeGreaterThanOrEqual(AA_CONTRAST);
        });
      }
    }
  }
});

describe('text', () => {
  for (const scheme of SCHEMES) {
    test(`passes AA on its backgrounds in ${scheme}`, () => {
      expect(findContrastFailures(PALETTE[scheme], AA_CONTRAST)).toEqual([]);
    });

    test(`passes AAA on its backgrounds in ${scheme} with more contrast`, () => {
      const colors = {...PALETTE[scheme], ...MORE_CONTRAST[scheme]};

      expect(findContrastFailures(colors, AAA_CONTRAST)).toEqual([]);
    });
  }
});

/*
 * Helpers.
 */

/** Each text role and background in `colors` that falls under `minimum`, with its ratio. */
function findContrastFailures(
  colors: Readonly<Record<PaletteRole, string>>,
  minimum: number
): readonly string[] {
  return TEXT_ON.flatMap(([text, backgrounds]) =>
    backgrounds.flatMap(background => {
      const ratio = computeContrastRatio(hexToLinearRgb(colors[text]), hexToLinearRgb(colors[background]));
      return ratio < minimum ? [`${text} on ${background}: ${ratio.toFixed(2)}`] : [];
    })
  );
}

/** `base` with `percent` of `over` laid on it, as `color-mix(in srgb, …)` over a fill composites. */
function mixColors(base: string, over: string, percent: number): string {
  const share = percent / 100;
  const overChannels = readChannels(over);
  const mixed = readChannels(base).map((channel, index) =>
    Math.round(channel * (1 - share) + (overChannels[index] ?? 0) * share)
  );
  return `#${mixed.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
}

function readChannels(hex: string): readonly number[] {
  const channels = hex.match(/[0-9a-f]{2}/gi);
  if (channels === null || channels.length !== 3) {
    throw new Error(`"${hex}" is not a six-digit hex color.`);
  }
  return channels.map(channel => parseInt(channel, 16));
}

function hexToLinearRgb(hex: string): LinearRgb {
  const [r = 0, g = 0, b = 0] = readChannels(hex).map(channel => toLinear(channel / 255));
  return [r, g, b];
}

/** WCAG 2 contrast ratio, 1 to 21. */
function computeContrastRatio(a: LinearRgb, b: LinearRgb): number {
  const [brighter = 0, darker = 0] = [computeLuminance(a), computeLuminance(b)].toSorted((p, q) => q - p);
  return (brighter + 0.05) / (darker + 0.05);
}

/** CIE76 distance in Lab. Under about 10, two colors read as the same at a glance. */
function computeColorDistance(a: LinearRgb, b: LinearRgb): number {
  const p = toLab(a);
  const q = toLab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function computeLuminance(color: LinearRgb): number {
  return 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
}

function toLab([r, g, b]: LinearRgb): readonly [number, number, number] {
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / WHITE.x;
  const y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / WHITE.y;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / WHITE.z;
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
