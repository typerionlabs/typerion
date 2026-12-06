import {describe, expect, test} from 'vitest';

import {MORE_CONTRAST, ORBIT_ACCENT, PALETTE} from '#/palette.ts';
import type {ColorScheme, PaletteRole} from '#/palette.ts';
import {FILLED_TINT_PERCENT, INLINE_CODE_TINT_PERCENT, TINT_PERCENT} from '#/theme/tints.ts';

/*
 * Types.
 */

/** Linear-light sRGB, each channel 0 to 1. */
type LinearRgb = readonly [number, number, number];

/*
 * Constants.
 */

/** CIE76 distance between adjacent states, enough to read as a change rather than rounding noise. */
const MIN_STATE_DISTANCE = 3;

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
  // A label chip's muted words on the code well.
  ['textMuted', ['codeBg']],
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

describe('control state layers', () => {
  for (const scheme of SCHEMES) {
    for (const contrast of ['normal', 'more'] as const) {
      const colors = contrast === 'more' ? {...PALETTE[scheme], ...MORE_CONTRAST[scheme]} : PALETTE[scheme];
      const minimum = contrast === 'more' ? AAA_CONTRAST : AA_CONTRAST;
      for (const fill of ['accent', 'danger', 'surface', 'page'] as const) {
        test(`${fill} states stay distinct and readable on ${scheme} with ${contrast} contrast`, () => {
          const isFilled = fill === 'accent' || fill === 'danger';
          const steps = isFilled ? FILLED_TINT_PERCENT : TINT_PERCENT;
          const text = hexToLinearRgb(isFilled ? colors.onAccent : colors.text);
          const faces = [0, steps.hover, steps.active, steps.activeHover, steps.pressed].map(percent =>
            hexToLinearRgb(mixColors(colors[fill], colors.text, percent))
          );
          for (const [index, face] of faces.entries()) {
            expect(computeContrastRatio(face, text)).toBeGreaterThanOrEqual(minimum);
            if (index > 0) {
              expect(computeColorDistance(faces[index - 1]!, face)).toBeGreaterThanOrEqual(
                MIN_STATE_DISTANCE
              );
            }
          }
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

describe('dark inline code and label chips', () => {
  const lightStep = computeContrastRatio(
    hexToLinearRgb(PALETTE.light.codeBg),
    hexToLinearRgb(PALETTE.light.surface)
  );
  for (const contrast of ['normal', 'more'] as const) {
    const colors = contrast === 'more' ? {...PALETTE.dark, ...MORE_CONTRAST.dark} : PALETTE.dark;
    const minimum = contrast === 'more' ? AAA_CONTRAST : AA_CONTRAST;
    for (const background of ['page', 'surface'] as const) {
      test(`stands apart from the ${background} as light's code does from white, with readable code and label text, with ${contrast} contrast`, () => {
        const chip = hexToLinearRgb(mixColors(colors[background], colors.text, INLINE_CODE_TINT_PERCENT));

        expect(computeContrastRatio(chip, hexToLinearRgb(colors[background]))).toBeGreaterThanOrEqual(
          lightStep
        );
        expect(computeContrastRatio(chip, hexToLinearRgb(colors.codeText))).toBeGreaterThanOrEqual(minimum);
        expect(computeContrastRatio(chip, hexToLinearRgb(colors.textMuted))).toBeGreaterThanOrEqual(minimum);
      });
    }
  }
});

describe('the orbit accent', () => {
  for (const scheme of SCHEMES) {
    for (const contrast of ['normal', 'more'] as const) {
      const variant = contrast === 'more' ? (`${scheme}More` as const) : scheme;
      const base = contrast === 'more' ? {...PALETTE[scheme], ...MORE_CONTRAST[scheme]} : PALETTE[scheme];
      const colors = {...base, ...ORBIT_ACCENT[variant]};
      const minimum = contrast === 'more' ? AAA_CONTRAST : AA_CONTRAST;
      test(`reads on its backgrounds, and its text on it through every state, on ${scheme} with ${contrast} contrast`, () => {
        expect(findContrastFailures(colors, minimum)).toEqual([]);
        const text = hexToLinearRgb(colors.onAccent);
        const steps = FILLED_TINT_PERCENT;
        for (const percent of [steps.hover, steps.active, steps.activeHover, steps.pressed]) {
          const face = hexToLinearRgb(mixColors(colors.accent, colors.text, percent));
          expect(computeContrastRatio(face, text)).toBeGreaterThanOrEqual(minimum);
        }
      });
    }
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

/** CIE76 distance in Lab. */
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
