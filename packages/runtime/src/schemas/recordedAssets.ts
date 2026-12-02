import * as v from 'valibot';

import {MAX_FRAME_HEIGHT} from '#/schemas/limits.ts';
import {CHART_FONT_FAMILY} from '#/theme.ts';

/*
 * Constants.
 */

const SHA_256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const NATIVE_DRAWING_VERSION = 1;
const MAX_DRAWING_WIDTH = 7680;
const MAX_PROOF_WIDTHS = 256;

/** Both sides of known saved-image and legend boundaries, plus fractional column widths. */
export const RECORDED_DRAWING_WIDTHS = [
  200, 320, 330, 390, 479, 480, 519, 519.5, 520, 600, 640, 700, 768, 927, 927.5, 928, 1000
] as const;

export const RECORDED_DRAWING_APPEARANCES = [
  'light',
  'dark',
  'more-light',
  'more-dark',
  'forced-light',
  'forced-dark'
] as const;

/** Shared with the live display's envelope, in CSS pixels. */
export const FIGURE_PADDING = 12;

/*
 * Schemas.
 */

/** A recorded file's name: the SHA-256 of its text, as 64 lowercase hex digits. */
export const recordedHashSchema = v.pipe(v.string(), v.regex(SHA_256_HEX_PATTERN));

const positiveDimensionSchema = v.pipe(v.number(), v.finite(), v.minValue(Number.MIN_VALUE));

const verifiedWidthsSchema = v.pipe(
  v.array(v.pipe(positiveDimensionSchema, v.maxValue(MAX_DRAWING_WIDTH))),
  v.maxLength(MAX_PROOF_WIDTHS),
  v.check(
    widths => widths.every((width, index) => index === 0 || width > (widths[index - 1] ?? 0)),
    'Proof widths are unique and ordered.'
  ),
  v.check(
    widths => RECORDED_DRAWING_WIDTHS.every(width => widths.includes(width)),
    'Every required drawing width has a proof.'
  ),
  v.readonly()
);

const eligibilitySchema = v.variant('isEligible', [
  v.strictObject({
    isEligible: v.literal(true),
    verifier: v.literal('drawn-content-v1'),
    widths: verifiedWidthsSchema
  }),
  v.strictObject({
    isEligible: v.literal(false),
    reason: v.picklist([
      'responsive-layout',
      'unsupported-drawing',
      'unsupported-font',
      'legend-overflow',
      'drawing-mismatch',
      'live-data',
      'unverified-execution',
      'byte-budget'
    ])
  })
]);

/**
 * A portable drawing is an SVG figure asset per appearance, with used shipped faces embedded in each
 * asset. Repeated hashes deduplicate identical appearances. Eligibility covers every appearance.
 */
export const recordedNativeDrawingSchema = v.pipe(
  v.strictObject({
    version: v.literal(NATIVE_DRAWING_VERSION),
    layout: v.optional(v.literal('fixed')),
    envelope: v.strictObject({
      padding: v.literal(FIGURE_PADDING),
      align: v.literal('center'),
      width: v.literal('intrinsic-cap'),
      height: v.literal('aspect-ceil'),
      intrinsicWidth: v.pipe(positiveDimensionSchema, v.maxValue(MAX_DRAWING_WIDTH)),
      intrinsicHeight: v.pipe(positiveDimensionSchema, v.maxValue(MAX_FRAME_HEIGHT - 2 * FIGURE_PADDING))
    }),
    fonts: v.pipe(
      v.array(
        v.strictObject({
          family: v.literal(CHART_FONT_FAMILY),
          weight: v.picklist(['400', '600']),
          hash: recordedHashSchema
        })
      ),
      v.maxLength(2),
      v.check(
        fonts => new Set(fonts.map(font => font.weight)).size === fonts.length,
        'A shipped face is listed once.'
      ),
      v.readonly()
    ),
    appearances: v.optional(
      v.strictObject({
        light: recordedHashSchema,
        dark: recordedHashSchema,
        'more-light': recordedHashSchema,
        'more-dark': recordedHashSchema,
        'forced-light': recordedHashSchema,
        'forced-dark': recordedHashSchema
      })
    ),
    eligibility: eligibilitySchema
  }),
  v.check(
    drawing => !drawing.eligibility.isEligible || drawing.appearances !== undefined,
    'An eligible drawing needs every appearance.'
  )
);

/*
 * Inferred types.
 */

export type RecordedNativeDrawing = v.InferOutput<typeof recordedNativeDrawingSchema>;
