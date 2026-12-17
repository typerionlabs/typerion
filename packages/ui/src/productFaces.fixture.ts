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
 *
 * Firefox and WebKit fail an `optional` face for the page's life when its file takes more than about
 * 100 ms, and a busy test server can take longer. So each face loads from a finished preload, which
 * Firefox hands to the face, and with `block` display, which WebKit honors.
 * @sideEffect Loads the font files, and adds and removes preloads and measuring text in the document.
 * @throws When a file doesn't load, or a face is still not in use after `FACE_FRAMES` frames, naming it.
 */
export async function readyProductFaces(): Promise<void> {
  const optionalFaces = [...document.fonts].filter(face => face.display === 'optional');
  setFacesDisplay(optionalFaces, 'block');
  try {
    for (const {family, weight, file} of listWebFaces()) {
      await readyFace({family, weight, file});
    }
  } finally {
    setFacesDisplay(optionalFaces, 'optional');
  }
}

/** @throws When `file` doesn't load, or its face isn't in use after `FACE_FRAMES` frames. */
async function readyFace({family, weight, file}: {family: string; weight: number; file: string}) {
  // The reference face uses bytes independently of the CSS face's URL loading.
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
  const preload = await preloadFont(fontUrl, file);
  try {
    await document.fonts.load(`${weight} 16px '${family}'`);
  } catch (cause) {
    throw new Error(`The CSS font ${family} ${weight} (${file}) couldn't load.`, {cause});
  } finally {
    preload.remove();
  }
  await waitForFace({family, ownFamily, weight});
  document.fonts.delete(own);
}

/**
 * Preloads the font at `url` and waits until it arrives, so a CSS face with the same URL takes the
 * finished response instead of waiting on the server.
 * @sideEffect Adds a preload link to the document's head, which the caller removes.
 * @throws When the file doesn't load, naming `file`.
 */
async function preloadFont(url: URL, file: string): Promise<HTMLLinkElement> {
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'font';
  // A CSS face fetches in CORS mode, and only a preload made the same way serves it.
  link.crossOrigin = 'anonymous';
  link.href = url.href;
  await new Promise<void>((resolve, reject) => {
    link.addEventListener('load', () => resolve());
    link.addEventListener('error', () => reject(new Error(`The font fixture couldn't preload ${file}.`)));
    document.head.append(link);
  });
  return link;
}

/** @sideEffect Sets each face's `font-display`, which Firefox ignores on a face its CSS declares. */
function setFacesDisplay(faces: readonly FontFace[], display: FontDisplay) {
  for (const face of faces) {
    face.display = display;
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
