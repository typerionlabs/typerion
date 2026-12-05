import {listWebFaces} from '#/theme/fontFaces.ts';

/*
 * Constants.
 */

/** A face's own text, long enough that its width tells it from a fallback sized to match it. */
const SAMPLE = '0'.repeat(1000);

/** How many frames a loaded face has to take over its text before the run stops. */
const FACE_FRAMES = 30;

/*
 * Helpers.
 */

/**
 * Loads every web face before a test lays out text, and checks each is in use. The faces declare
 * `font-display: optional`, so text laid out before its face arrives keeps the fallback, and a width
 * measured then is the fallback's. In use means a run of text in the face's family is exactly as wide
 * as the same run in that face's own file, loaded on its own.
 * @sideEffect Loads the font files, and adds and removes measuring text in the document.
 * @throws When a face is still not in use after `FACE_FRAMES` frames, naming it.
 */
export async function readyProductFaces(): Promise<void> {
  for (const {family, weight, file} of listWebFaces()) {
    // The reference face uses bytes independently of the CSS face's optional URL loading.
    const fontUrl = new URL(`../fonts/${file}`, import.meta.url);
    const response = await fetch(fontUrl);
    if (!response.ok) {
      throw new Error(`The font fixture couldn't read ${file}: HTTP ${response.status}.`);
    }
    const ownFamily = `${family} own file`;
    const own = new FontFace(ownFamily, await response.arrayBuffer(), {
      weight: String(weight)
    });
    document.fonts.add(await own.load());
    try {
      await document.fonts.load(`${weight} 16px '${family}'`);
    } catch (cause) {
      throw new Error(`The CSS font ${family} ${weight} (${file}) couldn't load.`, {cause});
    }
    await waitForFace({family, ownFamily, weight});
    document.fonts.delete(own);
  }
}

/** @throws When `family`'s text isn't as wide as its own file's within `FACE_FRAMES` frames. */
async function waitForFace({family, ownFamily, weight}: {family: string; ownFamily: string; weight: number}) {
  const inFamily = drawSample(family, weight);
  const inOwnFile = drawSample(ownFamily, weight);
  try {
    for (let frame = 0; frame < FACE_FRAMES; frame += 1) {
      if (inFamily.getBoundingClientRect().width === inOwnFile.getBoundingClientRect().width) {
        return;
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    throw new Error(
      `${family} ${weight} isn't in use after ${FACE_FRAMES} frames, so tests would measure its fallback. Check that the page's CSS declares it and that its file loads.`
    );
  } finally {
    inFamily.remove();
    inOwnFile.remove();
  }
}

/** @sideEffect Adds a line of the sample, in `family` at `weight`, out of the way of every test. */
function drawSample(family: string, weight: number): HTMLElement {
  const line = document.createElement('span');
  line.textContent = SAMPLE;
  line.style.cssText = `position: absolute; inset-inline-start: -99999px; white-space: nowrap; font: ${weight} 16px '${family}', monospace`;
  document.body.append(line);
  return line;
}
