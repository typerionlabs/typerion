import * as v from 'valibot';
import {expect, test} from 'vite-plus/test';

import {RECORDED_DRAWING_WIDTHS, recordedNativeDrawingSchema} from '#/schemas/recordedAssets.ts';
import type {RecordedNativeDrawing} from '#/schemas/recordedAssets.ts';

/*
 * Constants.
 */

const NATIVE: RecordedNativeDrawing = {
  version: 1,
  envelope: {
    padding: 12,
    align: 'center',
    width: 'intrinsic-cap',
    height: 'aspect-ceil',
    intrinsicWidth: 640,
    intrinsicHeight: 220
  },
  fonts: [{family: 'Typerion Sans', weight: '400', hash: 'f'.repeat(64)}],
  appearances: {
    light: 'a'.repeat(64),
    dark: 'b'.repeat(64),
    'more-light': 'a'.repeat(64),
    'more-dark': 'b'.repeat(64),
    'forced-light': 'a'.repeat(64),
    'forced-dark': 'b'.repeat(64)
  },
  eligibility: {isEligible: true, verifier: 'drawn-content-v1', widths: RECORDED_DRAWING_WIDTHS}
};

/*
 * Tests.
 */

test('accepts deduplicated appearances and shipped used fonts, without requiring both faces', () => {
  expect(v.safeParse(recordedNativeDrawingSchema, NATIVE).success).toBe(true);
  expect(v.safeParse(recordedNativeDrawingSchema, {...NATIVE, fonts: []}).success).toBe(true);
});

for (const [name, native] of [
  ['unknown version', {...NATIVE, version: 2}],
  ['zero intrinsic width', {...NATIVE, envelope: {...NATIVE.envelope, intrinsicWidth: 0}}],
  ['unshared padding', {...NATIVE, envelope: {...NATIVE.envelope, padding: 10}}],
  ['stretched height', {...NATIVE, envelope: {...NATIVE.envelope, height: 'stretch'}}],
  ['missing appearance', {...NATIVE, appearances: {...NATIVE.appearances, 'forced-dark': undefined}}],
  ['no appearance assets', {...NATIVE, appearances: undefined}],
  ['unshipped font', {...NATIVE, fonts: [{...NATIVE.fonts[0], family: 'Local font'}]}],
  ['duplicate face', {...NATIVE, fonts: [...NATIVE.fonts, ...NATIVE.fonts]}],
  [
    'partial width proof',
    {...NATIVE, eligibility: {...NATIVE.eligibility, widths: [330, 390, 600, 768, 928]}}
  ],
  [
    'duplicate width proof',
    {...NATIVE, eligibility: {...NATIVE.eligibility, widths: [...RECORDED_DRAWING_WIDTHS, 1000]}}
  ],
  ['unversioned proof', {...NATIVE, eligibility: {...NATIVE.eligibility, verifier: undefined}}],
  ['invented reason', {...NATIVE, eligibility: {isEligible: false, reason: 'looks-close'}}]
] as const) {
  test(`refuses ${name} before a reader can treat it as a first drawing`, () => {
    expect(v.safeParse(recordedNativeDrawingSchema, native).success).toBe(false);
  });
}

test('preserves an explicit refusal independently of the portable scripts-off drawing', () => {
  const refused = {...NATIVE, eligibility: {isEligible: false, reason: 'responsive-layout'}};
  expect(v.safeParse(recordedNativeDrawingSchema, refused).success).toBe(true);
  expect(v.safeParse(recordedNativeDrawingSchema, {...refused, appearances: undefined}).success).toBe(true);
});
