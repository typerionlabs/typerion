import {expect, test} from 'vitest';

import {FONT_STACKS, listWebFaces} from '#/theme/fontFaces.ts';

/*
 * Constants.
 */

/** A face's own text, long enough that its width tells it from a fallback sized to match it. */
const SAMPLE = '0'.repeat(1000);

/** Each family's stack, as the design system's tokens set it on text. */
const STACKS: Readonly<Record<string, string>> = {
  'Typerion Sans': FONT_STACKS.body,
  Michroma: FONT_STACKS.display,
  'Ioskeley Mono NL': FONT_STACKS.mono
};

/*
 * Tests.
 */

// First in its file, so it lays out text before anything else in the page could have loaded a face.
test('the first text a test file lays out is in the design system’s own faces, not their fallbacks', async () => {
  for (const {family, weight, file} of listWebFaces()) {
    const inStack = drawSample(STACKS[family] ?? '', weight);
    const ownFamily = `${family} own file`;
    const own = new FontFace(ownFamily, `url(${new URL(`../fonts/${file}`, import.meta.url).href})`, {
      weight: String(weight)
    });
    document.fonts.add(await own.load());
    const inOwnFile = drawSample(`'${ownFamily}'`, weight);

    expect(inStack.getBoundingClientRect().width, `${family} ${weight}`).toBe(
      inOwnFile.getBoundingClientRect().width
    );
    inStack.remove();
    inOwnFile.remove();
    document.fonts.delete(own);
  }
});

test('the faces keep the display their CSS declares once the setup has them in use', () => {
  const webFamilies = new Set(listWebFaces().map(({family}) => family));
  const displays = [...document.fonts].filter(face => webFamilies.has(face.family)).map(face => face.display);

  expect(displays.length).toBeGreaterThan(0);
  expect(new Set(displays)).toEqual(new Set(['optional']));
});

/*
 * Helpers.
 */

/** @sideEffect Adds a line of the sample, in `stack` at `weight`. */
function drawSample(stack: string, weight: number): HTMLElement {
  const line = document.createElement('span');
  line.textContent = SAMPLE;
  line.style.cssText = `position: absolute; white-space: nowrap; font: ${weight} 16px ${stack}`;
  document.body.append(line);
  return line;
}
