import '#/index.css';
import {expect, test} from 'vitest';

import {FONT_FACES} from '#/theme/fontFaces.ts';

/*
 * Constants.
 */

/** Mixed case, digits and punctuation, so the width compared is a line's, not one letter's. */
const SAMPLE = 'The quick brown fox jumps over 12 lazy dogs, then runs 3.5 km home.';

const SAMPLE_SIZE_PX = 32;

/**
 * Matching average letter widths leaves a real line a little off. Past this, a late font visibly moves
 * the line's end.
 */
const WIDTH_TOLERANCE = 0.04;

/** A line box rounds its ascent and descent apart, so the two can land a pixel apart. */
const HEIGHT_TOLERANCE_PX = 1;

const FALLBACK_FAMILY = /^(.+) Fallback (.+)$/;

/** Linux's usual Arial, with Arial's letter widths, so a face sized from Arial fits it too. */
const LINUX_ARIAL = /local\('Liberation Sans( Bold)?'\)/;

/*
 * Tests.
 */

for (const [fallbackFamily, rules] of Object.entries(FONT_FACES)) {
  const [, webFamily, systemName] = FALLBACK_FAMILY.exec(fallbackFamily) ?? [];
  if (webFamily === undefined) {
    continue;
  }
  for (const {fontWeight} of Array.isArray(rules) ? rules : [rules]) {
    const weight = String(fontWeight);
    test(`${webFamily} ${weight} and its ${systemName} fallback set a line in the same box`, async ({
      skip
    }) => {
      const font = `${weight} ${SAMPLE_SIZE_PX}px`;
      const isInstalled = await document.fonts.load(`${font} '${fallbackFamily}'`).then(
        faces => faces.length > 0,
        () => false
      );
      if (!isInstalled) {
        skip(`${systemName} isn't installed here.`);
      }
      await document.fonts.load(`${font} '${webFamily}'`);

      const webBox = measureSample(webFamily, font);
      const fallbackBox = measureSample(fallbackFamily, font);

      expect(Math.abs(fallbackBox.height - webBox.height)).toBeLessThanOrEqual(HEIGHT_TOLERANCE_PX);
      expect(Math.abs(fallbackBox.width / webBox.width - 1)).toBeLessThan(WIDTH_TOLERANCE);
    });
  }
}

test('every fallback sized from Arial also names Linux’s Arial, so a Linux page keeps its lines', () => {
  const arialFaces = Object.entries(FONT_FACES)
    .filter(([family]) => FALLBACK_FAMILY.exec(family)?.[2] === 'Arial')
    .flatMap(([, rules]) => (Array.isArray(rules) ? rules : [rules]));

  expect(arialFaces).not.toHaveLength(0);
  for (const face of arialFaces) {
    expect(String(face.src)).toMatch(LINUX_ARIAL);
  }
});

/*
 * Helpers.
 */

/**
 * The box `SAMPLE` takes on one line in `family`, at the line height the font itself asks for.
 * @sideEffect Adds a line to the page and removes it.
 */
function measureSample(family: string, font: string): DOMRect {
  const line = document.createElement('span');
  line.textContent = SAMPLE;
  Object.assign(line.style, {display: 'inline-block', whiteSpace: 'nowrap', font: `${font} '${family}'`});
  document.body.append(line);
  const box = line.getBoundingClientRect();
  line.remove();
  return box;
}
