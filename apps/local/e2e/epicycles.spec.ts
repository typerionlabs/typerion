import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const CANVAS = 'iframe[title="View of cell drawing"]';
const READY_MS = 60_000;
const SETTLED_FRAMES = 12;

/*
 * Tests.
 */

test('the reader animates visible canvas pixels without control intent', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.goto('/examples/epicycles');
  const picture = page.locator('[data-view-cell="drawing"] img');
  await expect(picture).toBeVisible();
  await expect(page.getByTitle('Notebook runtime', {exact: true})).not.toHaveAttribute('src');
  const box = await picture.boundingBox();
  await page.evaluate(() => {
    const probe = {sizes: new Set<string>(), blankFrames: 0, isStopped: false};
    Reflect.set(window, 'autoplayPaint', probe);
    const sample = (): void => {
      const figure = document.querySelector('[data-view-cell="drawing"]')!;
      const bounds = figure.getBoundingClientRect();
      probe.sizes.add(`${bounds.width}:${bounds.height}`);
      if (figure.querySelector('img') === null && figure.getAttribute('data-view-ready') !== 'true') {
        probe.blankFrames += 1;
      }
      if (!probe.isStopped) {
        requestAnimationFrame(sample);
      }
    };
    requestAnimationFrame(sample);
  });
  await picture.scrollIntoViewIfNeeded();
  const canvas = page.frameLocator(CANVAS).getByRole('slider', {name: 'Drawing progress'});
  await expect(canvas).toHaveAttribute('aria-valuetext', /drawn with 12 circles/, {timeout: READY_MS});
  const first = await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  await expect
    .poll(() => canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL()))
    .not.toBe(first);
  const paint = await page.evaluate(() => {
    const probe = Reflect.get(window, 'autoplayPaint');
    probe.isStopped = true;
    return {sizes: [...probe.sizes], blankFrames: probe.blankFrames};
  });
  expect(paint.blankFrames).toBe(0);
  expect(paint.sizes).toHaveLength(1);
  const liveBox = await page.locator(CANVAS).boundingBox();
  expect(liveBox?.width).toBeCloseTo(box!.width, 0);
  expect(liveBox?.height).toBeCloseTo(box!.height, 0);
});

test('a first edit during visibility startup keeps the latest circles value', async ({page}) => {
  const startup = Promise.withResolvers<void>();
  const request = {hasStarted: false};
  await page.route(/\/runtime\.html(?:\?|$)/, async route => {
    request.hasStarted = true;
    await startup.promise;
    await route.continue();
  });
  try {
    await page.goto('/examples/epicycles');
    await page.locator('[data-view-cell="drawing"] img').scrollIntoViewIfNeeded();
    await expect.poll(() => request.hasStarted).toBe(true);
    const circles = page.getByRole('textbox', {name: 'Circles, typed', exact: true});
    await circles.fill('25');
    await circles.press('Enter');
    await expect(circles).toHaveValue('25');
    startup.resolve();
    await page.locator(CANVAS).scrollIntoViewIfNeeded();
    const canvas = page.frameLocator(CANVAS).getByRole('slider', {name: 'Drawing progress'});
    await expect(canvas).toHaveAttribute('aria-valuetext', /drawn with 25 circles/, {timeout: READY_MS});
    await expect(circles).toHaveValue('25');
  } finally {
    startup.resolve();
    await page.unrouteAll({behavior: 'wait'});
  }
});

test('a TypeScript-only autoplay clock already changes canvas pixels without intent', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.goto('/examples/orbits');
  const frame = page.locator('iframe[title="View of cell orbit"]');
  await frame.scrollIntoViewIfNeeded();
  const canvas = page.frameLocator('iframe[title="View of cell orbit"]').locator('canvas');
  await expect(canvas).toBeVisible({timeout: READY_MS});
  const first = await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  await expect
    .poll(() => canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL()))
    .not.toBe(first);
});

test('reduced motion keeps the complete mark, while the slider and keyboard redraw it', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/examples/epicycles');
  const picture = page.locator('[data-view-cell="drawing"] img');
  await picture.scrollIntoViewIfNeeded();
  await page.evaluate(async count => {
    for (let frame = 0; frame < count; frame += 1) {
      await new Promise(requestAnimationFrame);
    }
  }, SETTLED_FRAMES);
  await expect(picture).toBeVisible();
  await expect(page.getByTitle('Notebook runtime', {exact: true})).not.toHaveAttribute('src');
  await page.getByRole('slider', {name: 'Circles', exact: true}).focus();
  const frame = page.frameLocator(CANVAS);
  const canvas = frame.getByRole('slider', {name: 'Drawing progress'});
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute('aria-valuetext', '100% drawn with 12 circles', {timeout: READY_MS});
  await expect(canvas).toHaveAccessibleDescription(/Drag or use the arrow keys to scrub/);
  const complete = await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  await canvas.evaluate(async () => {
    for (let frame = 0; frame < 12; frame += 1) {
      await new Promise(requestAnimationFrame);
    }
  });
  expect(await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())).toBe(complete);
  await canvas.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(canvas).toHaveAttribute('aria-valuenow', '98');
  expect(await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())).not.toBe(complete);
  await page.keyboard.press('Home');
  await expect(canvas).toHaveAttribute('aria-valuenow', '0');
  await page.keyboard.press('End');
  await expect(canvas).toHaveAttribute('aria-valuenow', '100');
  const slider = page.getByRole('slider', {name: 'Circles', exact: true});
  await slider.focus();
  await page.keyboard.press('Home');
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute('aria-valuetext', '100% drawn with 3 circles', {timeout: READY_MS});
  const rough = await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  await slider.focus();
  await page.keyboard.press('End');
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute('aria-valuetext', '100% drawn with 50 circles', {timeout: READY_MS});
  expect(await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())).not.toBe(rough);
});

test('click and Space pause the drawing, and leaving the screen suspends it', async ({page}) => {
  await page.goto('/examples/epicycles');
  await page.getByRole('slider', {name: 'Circles', exact: true}).focus();
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  const canvas = page.frameLocator(CANVAS).getByRole('slider', {name: 'Drawing progress'});
  await expect(canvas).toHaveAttribute('aria-valuetext', /drawn with 12 circles/, {timeout: READY_MS});
  const initial = await canvas.getAttribute('aria-valuenow');
  await expect(canvas).not.toHaveAttribute('aria-valuenow', initial!);
  await canvas.click();
  const paused = await canvas.getAttribute('aria-valuenow');
  await settle();
  await expect(canvas).toHaveAttribute('aria-valuenow', paused!);
  await page.keyboard.press('Space');
  await expect(canvas).not.toHaveAttribute('aria-valuenow', paused!);
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle();
  const hidden = await canvas.getAttribute('aria-valuenow');
  await settle();
  await expect(canvas).toHaveAttribute('aria-valuenow', hidden!);

  async function settle(): Promise<void> {
    await page.evaluate(async count => {
      for (let frame = 0; frame < count; frame += 1) {
        await new Promise(requestAnimationFrame);
      }
    }, SETTLED_FRAMES);
  }
});
