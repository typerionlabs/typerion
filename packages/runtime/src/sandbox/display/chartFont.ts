/*
 * Every chart draws its words in the chart font, which the sandbox serves, so a display frame measures
 * each word in the font it draws in.
 */

import {createLoadFailure} from '#/sandbox/display/loadFailure.ts';
import {CHART_FONT_FACES, CHART_FONT_FAMILY} from '#/theme.ts';

/*
 * Constants.
 */

/**
 * How long a figure waits for the chart font, which is small and usually loaded before the figure
 * arrives. A font request whose connection was lost never settles, so waiting on it alone would hang
 * the figure with no failure to report.
 */
export const CHART_FONT_WAIT_MS = 3000;

/**
 * Waits for every face, so nothing measures a word in a fallback first.
 * Firefox can expose CSS rules before their faces enter its font set.
 * @sideEffect Loads and registers the shipped faces directly.
 * @throws A load failure when a face doesn't load, since a chart laid out in another font would draw
 * out of place.
 */
export async function loadChartFont(fonts: FontFaceSet): Promise<void> {
  const loaded = await Promise.all(
    CHART_FONT_FACES.map(face =>
      new FontFace(CHART_FONT_FAMILY, `url('${face.path}') format('woff2')`, {
        weight: face.weight,
        display: 'block'
      }).load()
    )
  ).catch((error: unknown) => {
    throw createLoadFailure(`The chart font didn't load: ${String(error)}`);
  });
  for (const face of loaded) {
    fonts.add(face);
  }
}

/*
 * Helpers.
 */

/**
 * Settles once `font` loads, or after `CHART_FONT_WAIT_MS`, when the figure draws in the font stack's
 * fallback rather than not at all.
 * @throws `font`'s failure, when it fails within the wait.
 */
export function waitForChartFont(font: Promise<void>): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, CHART_FONT_WAIT_MS);
    font.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}
