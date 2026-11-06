/*
 * Every chart draws its words in the chart font, which the sandbox serves, so a display frame measures
 * each word in the font it draws in.
 */

import {createLoadFailure} from '#/sandbox/display/loadFailure.ts';
import {CHART_FONT_FACES, CHART_FONT_FAMILY} from '#/theme.ts';

/*
 * Constants.
 */

/** Any size loads the whole face. */
const PROBE_SIZE = '16px';

/** Words wait for their face rather than draw twice. */
export const CHART_FONT_FACE_CSS = CHART_FONT_FACES.map(
  face =>
    `@font-face { font-family: '${CHART_FONT_FAMILY}'; src: url('${face.path}') format('woff2'); font-weight: ${face.weight}; font-display: block; }`
).join('\n');

/**
 * Waits for every face, so nothing measures a word in a fallback first.
 * @sideEffect Loads the font's files.
 * @throws A load failure when a face doesn't load, since a chart laid out in another font would draw
 * out of place.
 */
export async function loadChartFont(fonts: FontFaceSet): Promise<void> {
  const loaded = await Promise.all(
    CHART_FONT_FACES.map(face => fonts.load(`${face.weight} ${PROBE_SIZE} '${CHART_FONT_FAMILY}'`))
  ).catch((error: unknown) => {
    throw createLoadFailure(`The chart font didn't load: ${String(error)}`);
  });
  const missing = CHART_FONT_FACES.filter((_face, index) => loaded[index]?.length === 0);
  if (missing.length > 0) {
    throw createLoadFailure(`The chart font didn't load: ${missing.map(face => face.path).join(', ')}.`);
  }
}
