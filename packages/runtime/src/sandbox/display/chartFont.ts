/*
 * Every chart draws its words in the chart font, which the sandbox serves, so a display frame measures
 * each word in the font it draws in.
 */

import {createLoadFailure} from '#/sandbox/display/loadFailure.ts';
import {CHART_FONT_FACES, CHART_FONT_FAMILY} from '#/theme.ts';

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
