import type {Locator, Page} from '@playwright/test';

import {choosePreview, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;
type Reading = {readonly top: number; readonly scrollY: number};
type TraceWindow = Window & {controlGeometryTrace?: {tops: number[]; stop: () => void}};

/*
 * Constants.
 */

const PHONE_WIDTH = 390;
const PHONE_HEIGHT = 844;
const EDIT_PHONE_HEIGHT = 1600;
const MIN_WORDS = 1;
const MAX_WORDS = 60;
const DRAG_STEPS = 30;
const THUMB_EDGE_PX = 2;
const FIRST_TOUCH_MOVE_PX = 32;
const FINGER_DRIFT_PX = 20;
const MAX_LAYOUT_DRIFT_PX = 1;
const FRAME_VIEW_HEIGHT_PX = 120;
/** A cold notebook's runtime must load before its controls can be used. */
const READY_MS = 90_000;
/** Past the view's first height report, as in the PoC's settled-box observation. */
const SETTLED_MS = 500;
const AFTER = 'More of the notebook, under the slider.\n\n'.repeat(40);
const WORDS = computeWordsNotebook(MIN_WORDS, '');
const FRAMED_WORDS = computeWordsNotebook(MAX_WORDS, `[data-view] {height: ${FRAME_VIEW_HEIGHT_PX}px;}`);
const SHRINKING_WORDS = `---
typerion: 1
title: Fewer words
summary: ''
---

\`\`\`ts {#words}
import {computed, signal} from 'typerion:signal';

export const count = signal(${MAX_WORDS});
export const said = computed(() => 'word '.repeat(count.get()));
\`\`\`

<!-- cell said -->
\${cell.words.said}

\`\`\`ts {#control}
import {count} from 'cell:words';
import {slider} from 'typerion:input';
import {effect} from 'typerion:signal';

const words = slider({label: 'Words', min: ${MIN_WORDS}, max: ${MAX_WORDS}, value: ${MAX_WORDS}, step: 1});
effect(() => count.set(words.get()));
\`\`\`

<!-- cell after -->
${AFTER}`;

/*
 * Tests.
 */

test.use({hasTouch: true});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`in ${colorScheme}, a phone slider stays under the pointer while its readout grows and shrinks`, async ({
    page
  }, testInfo) => {
    const errors = collectErrors(page);
    await page.emulateMedia({colorScheme});
    const {slider, readout, box} = await openWords(page);
    const before = await readBox(readout);
    await page.screenshot({path: testInfo.outputPath(`preview-${colorScheme}-before.png`)});
    const y = box.y + box.height / 2;
    await traceTop(page);
    await page.mouse.move(box.x + THUMB_EDGE_PX, y);
    await page.mouse.down();
    try {
      await page.mouse.move(box.x + box.width - THUMB_EDGE_PX, y, {steps: DRAG_STEPS});
      await expect(slider).toHaveValue(String(MAX_WORDS));
      await expect(readout).toHaveText('word '.repeat(MAX_WORDS).trim());
      await expect.poll(async () => (await readBox(readout)).height).toBeGreaterThan(before.height * 3);
      await page.screenshot({path: testInfo.outputPath(`preview-${colorScheme}-held-growth.png`)});
      await page.mouse.move(box.x + THUMB_EDGE_PX, y, {steps: DRAG_STEPS});
      await expect(slider).toHaveValue(String(MIN_WORDS));
      await expect(readout).toHaveText('word');
      await expect(page.locator('html')).toHaveAttribute('data-control-quiet', '');
    } finally {
      await page.mouse.up();
    }
    expect(computeMaxDrift(await readTops(page))).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
    expect(errors).toEqual([]);
  });
}

test('near the top of Edit, shrinking real prose does not move the held phone slider', async ({
  page
}, testInfo) => {
  const errors = collectErrors(page);
  await page.setViewportSize({width: PHONE_WIDTH, height: EDIT_PHONE_HEIGHT});
  await openNotebookText(page, 'fewer-words.typerion.md', SHRINKING_WORDS);
  const slider = page.getByRole('slider', {name: 'Words', exact: true});
  await expect(slider).toBeVisible({timeout: READY_MS});
  const prose = page.getByRole('article', {name: 'Cell said', exact: true});
  const words = prose.locator('p').filter({hasText: /^word/});
  await expect(words).toContainText('word word word', {timeout: READY_MS});
  const box = await readSettledBox(slider);
  const y = box.y + box.height / 2;
  await traceTop(page);
  await page.mouse.move(box.x + box.width - THUMB_EDGE_PX, y);
  await page.mouse.down();
  try {
    await page.mouse.move(box.x + THUMB_EDGE_PX, y, {steps: DRAG_STEPS});
    await expect(slider).toHaveValue(String(MIN_WORDS));
    await expect(words).toHaveText('word');
    await expect(page.locator('html')).toHaveAttribute('data-control-quiet', '');
    await page.screenshot({path: testInfo.outputPath('edit-held-shrink.png')});
  } finally {
    await page.mouse.up();
  }
  expect(computeMaxDrift(await readTops(page))).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
  expect(errors).toEqual([]);
});

test('a real view keeps its own height while its surrounding output holds and settles', async ({
  page
}, testInfo) => {
  const errors = collectErrors(page);
  await page.setViewportSize({width: PHONE_WIDTH, height: PHONE_HEIGHT});
  await openNotebookText(page, 'framed-words.typerion.md', FRAMED_WORDS);
  await choosePreview(page);
  const frame = page.locator('iframe[title="View of cell words"]');
  const drawing = page.frameLocator('iframe[title="View of cell words"]').locator('[data-view]');
  await expect(drawing).toBeVisible({timeout: READY_MS});
  const figure = page.locator('figure', {has: frame});
  const before = await readSettledBox(figure);
  const readGap = async () => (await readBox(frame)).height - (await readBox(drawing)).height;
  const beforeGap = await readGap();
  const slider = page
    .getByRole('region', {name: 'Output of cell words'})
    .getByRole('slider', {name: 'Words', exact: true});
  await expect(slider).toHaveValue(String(MAX_WORDS));
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveValue(String(MIN_WORDS));
  await expect(figure.locator('output')).toHaveText('word');
  expect(Math.abs((await readGap()) - beforeGap)).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
  await expect.poll(async () => (await readBox(figure)).height).toBeLessThan(before.height);
  await readSettledBox(figure);
  expect(Math.abs((await readGap()) - beforeGap)).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
  await page.screenshot({path: testInfo.outputPath('frame-settled.png')});
  expect(errors).toEqual([]);
});

test('a horizontal-first thumb drag keeps its value and phone position through vertical drift', async ({
  page
}, testInfo) => {
  const errors = collectErrors(page);
  const {slider, readout, box} = await openWords(page);
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove', x: number, at: number) =>
    cdp.send('Input.dispatchTouchEvent', {type, touchPoints: [{x, y: at}]});
  await traceTop(page);
  try {
    await touch('touchStart', box.x + THUMB_EDGE_PX, y);
    await touch('touchMove', box.x + THUMB_EDGE_PX + FIRST_TOUCH_MOVE_PX, y);
    for (let step = 1; step <= DRAG_STEPS; step += 1) {
      const drift = step % 2 === 0 ? FINGER_DRIFT_PX : -FINGER_DRIFT_PX;
      await touch(
        'touchMove',
        box.x + THUMB_EDGE_PX + ((box.width - THUMB_EDGE_PX * 2) * step) / DRAG_STEPS,
        y + drift
      );
    }
    await expect(slider).toHaveValue(String(MAX_WORDS));
    await expect(readout).toHaveText('word '.repeat(MAX_WORDS).trim());
    await page.screenshot({path: testInfo.outputPath('touch-held-growth.png')});
  } finally {
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await cdp.detach();
  }
  expect(computeMaxDrift(await readTops(page))).toBeLessThanOrEqual(MAX_LAYOUT_DRIFT_PX);
  expect(errors).toEqual([]);
});

/*
 * Helpers.
 */

function computeWordsNotebook(value: number, style: string): string {
  return `---
typerion: 1
title: Words
summary: ''
---

\`\`\`ts {#words}
import {slider} from 'typerion:input';
import {computed} from 'typerion:signal';
import {readout} from 'typerion:view';

export const count = slider({label: 'Words', min: ${MIN_WORDS}, max: ${MAX_WORDS}, value: ${value}, step: 1});
readout(computed(() => 'word '.repeat(count.get())));
\`\`\`

\`\`\`html {for=words}
<div data-view></div>
\`\`\`

\`\`\`css {for=words}
${style}
\`\`\`

<!-- cell after -->
${AFTER}`;
}

/** @sideEffect Opens a real reactive notebook in phone Preview. */
async function openWords(page: Page): Promise<{slider: Locator; readout: Locator; box: Box}> {
  await page.setViewportSize({width: PHONE_WIDTH, height: PHONE_HEIGHT});
  await openNotebookText(page, 'words.typerion.md', WORDS);
  await choosePreview(page);
  await expect(page.getByRole('button', {name: /^Run cell words(?:, loading)?$/})).toHaveCount(0);
  const slider = page.getByRole('slider', {name: 'Words', exact: true});
  const readout = page.locator('output').filter({hasText: /^word/});
  await expect(slider).toBeVisible({timeout: READY_MS});
  await expect(readout).toHaveText('word', {timeout: READY_MS});
  return {slider, readout, box: await readSettledBox(slider)};
}

/** @sideEffect Records unhandled errors from this browser page. */
function collectErrors(page: Page): readonly string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  return errors;
}

/** @sideEffect Reads an actual rendered box, failing if it disappears. */
async function readBox(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('The geometry target has no rendered box.');
  }
  return box;
}

/** @sideEffect Reads geometry until it agrees across the PoC's settling interval. */
async function readSettledBox(locator: Locator): Promise<Box> {
  let previous: Box | undefined;
  let latest: Box | undefined;
  await expect
    .poll(
      async () => {
        const box = await readBox(locator);
        const isSettled =
          previous?.x === box.x &&
          previous.y === box.y &&
          previous.width === box.width &&
          previous.height === box.height;
        previous = box;
        latest = box;
        return isSettled;
      },
      {intervals: [SETTLED_MS]}
    )
    .toBe(true);
  if (latest === undefined) {
    throw new Error('No settled geometry was observed.');
  }
  return latest;
}

/** @sideEffect Observes painted geometry until `readTops` removes the trace. */
async function traceTop(page: Page): Promise<void> {
  await page.evaluate(() => {
    const tops: number[] = [];
    let previous: Reading | undefined;
    const read = (): Reading => {
      const slider = document.querySelector('[role="slider"], input[type="range"]');
      if (slider === null) {
        throw new Error('The traced slider disappeared.');
      }
      return {
        top: slider.getBoundingClientRect().top - (window.visualViewport?.offsetTop ?? 0),
        scrollY: window.scrollY
      };
    };
    const resizes = new ResizeObserver(() => {
      previous = read();
    });
    resizes.observe(document.documentElement);
    for (const output of document.querySelectorAll('article, figure')) {
      resizes.observe(output);
    }
    const step = (): void => {
      if (previous !== undefined) {
        // The next frame sees the scroll that corrected the previous frame's layout.
        tops.push(previous.top - (window.scrollY - previous.scrollY));
      }
      previous = read();
      frame = requestAnimationFrame(step);
    };
    let frame = requestAnimationFrame(step);
    (window as TraceWindow).controlGeometryTrace = {
      tops,
      stop: () => {
        cancelAnimationFrame(frame);
        resizes.disconnect();
      }
    };
  });
}

/** @sideEffect Stops this page's observation and returns its painted-frame positions. */
async function readTops(page: Page): Promise<readonly number[]> {
  return page.evaluate(() => {
    const observed = window as TraceWindow;
    const trace = observed.controlGeometryTrace;
    if (trace === undefined) {
      throw new Error('No slider geometry trace was started.');
    }
    trace.stop();
    delete observed.controlGeometryTrace;
    return trace.tops;
  });
}

function computeMaxDrift(tops: readonly number[]): number {
  const origin = tops[0];
  if (origin === undefined) {
    throw new Error('No painted frames were observed during the gesture.');
  }
  let drift = 0;
  for (const top of tops) {
    drift = Math.max(drift, Math.abs(top - origin));
  }
  return drift;
}
