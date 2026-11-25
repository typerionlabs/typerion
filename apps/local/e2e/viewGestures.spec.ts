/*
 * A 3D view in a page a reader scrolls: one finger or a plain wheel passes it by, and its frames are
 * drawn only while it is on screen.
 */

import type {Locator, Page} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/** The stars article, whose sky is a three.js scene under OrbitControls, which turn without zooming. */
const STARS_PATH = '/examples/stars';

const SKY_VIEW = 'iframe[title="View of cell sky"]';

/** A library article prepares its notebook on its first visit, which a cold dev server takes a while. */
const PREPARE_MS = 90_000;

/** How far a finger swipes up over the view, in CSS pixels. */
const SWIPE_PX = 240;

/** Observe work across browser paints rather than assume how many fit in one second. */
const PAINT_SAMPLES = 60;

/** A notebook whose view counts the frames it is given, with enough text after it to scroll it away. */
const FRAMES_NOTEBOOK = `---
typerion: 1
title: 'Frames'
---

\`\`\`ts {#frames}
import {view} from 'typerion:view';

const drawn = {count: 0};
function draw(): void {
  drawn.count += 1;
  view.textContent = String(drawn.count);
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
\`\`\`

\`\`\`html {for=frames}
<p data-view>0</p>
\`\`\`

${Array.from({length: 60}, (_, index) => `Paragraph ${index + 1}, so the view can be scrolled out of sight.`).join('\n\n')}

The end of the notebook.
`;

/*
 * Tests.
 */

test('one finger swiping up over a 3D view scrolls the page past it', async ({page, isMobile}) => {
  test.skip(!isMobile, 'A finger needs a touch screen from the page’s start.');
  const sky = await openSky(page);
  const box = (await sky.boundingBox())!;
  const before = await page.evaluate(() => window.scrollY);

  await swipeUp(page, {x: box.x + box.width / 2, y: box.y + box.height / 2});

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + SWIPE_PX / 2);
});

test('a plain wheel over a 3D view scrolls the page, and a model that never zooms says nothing of zooming', async ({
  page,
  isMobile
}) => {
  test.skip(isMobile, 'A wheel is a desktop’s.');
  const sky = await openSky(page);
  const box = (await sky.boundingBox())!;
  const before = await page.evaluate(() => window.scrollY);

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, SWIPE_PX);

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
  // The sky's controls turn zoom off, so its library takes no wheel and there's nothing to say.
  await expect(page.frameLocator(SKY_VIEW).locator('[data-gesture-hint]')).toHaveCount(0);
});

test('a view draws frames while it is on screen, and none once it is scrolled away', async ({page}) => {
  await gotoHydrated(page, '/');
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({
      name: 'frames.typerion.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(FRAMES_NOTEBOOK)
    });
  const count = page.frameLocator('iframe[title="View of cell frames"]').locator('[data-view]');
  await expect.poll(() => readCount(count), {timeout: PREPARE_MS}).toBeGreaterThan(0);

  const initial = await readCount(count);
  await expect.poll(() => readCount(count), {timeout: PREPARE_MS}).toBeGreaterThan(initial);

  await page.getByText('The end of the notebook.').scrollIntoViewIfNeeded();
  await expect(page.locator('iframe[title="View of cell frames"]')).not.toBeInViewport();
  await expect(count).toHaveAttribute('data-view-hidden', '');
  const hidden = await readCount(count);
  await page.evaluate(async samples => {
    for (let frame = 0; frame < samples; frame += 1) {
      const paint = Promise.withResolvers<void>();
      requestAnimationFrame(() => paint.resolve());
      await paint.promise;
    }
  }, PAINT_SAMPLES);
  expect(await readCount(count)).toBe(hidden);

  await page.locator('iframe[title="View of cell frames"]').scrollIntoViewIfNeeded();
  await expect(count).not.toHaveAttribute('data-view-hidden', '');
  await expect.poll(() => readCount(count), {timeout: PREPARE_MS}).toBeGreaterThan(hidden);
});

/*
 * Helpers.
 */

/** @sideEffect Opens the stars article and waits for its sky to draw, in view. */
async function openSky(page: Page) {
  await gotoHydrated(page, STARS_PATH);
  const sky = page.locator(SKY_VIEW);
  await sky.scrollIntoViewIfNeeded({timeout: PREPARE_MS});
  await expect
    .poll(() => sky.evaluate(frame => frame.style.getPropertyValue('--view-height')), {timeout: PREPARE_MS})
    .not.toBe('');
  // A camera control claims its canvas once it is made, and the page takes the upright swipes back.
  await expect(page.frameLocator(SKY_VIEW).locator('canvas')).toHaveCSS('touch-action', 'pan-y');
  return sky;
}

/**
 * One finger, pressed at `from` and drawn straight up, as a reader scrolls on a phone.
 * @sideEffect Sends touch events to the page.
 */
async function swipeUp(page: Page, from: {readonly x: number; readonly y: number}): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const steps = 8;
  await session.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [from]});
  for (const step of Array.from({length: steps}, (_, index) => index + 1)) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{x: from.x, y: from.y - (SWIPE_PX * step) / steps}]
    });
  }
  await session.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await session.detach();
}

async function readCount(count: Locator): Promise<number> {
  return Number(await count.textContent());
}
