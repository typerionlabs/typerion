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

test('reduced motion keeps the complete mark, while the slider and keyboard redraw it', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/examples/epicycles');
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
  await expect(page.getByText(/3 circles capture/)).toBeVisible({timeout: READY_MS});
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute('aria-valuetext', '100% drawn with 3 circles', {timeout: READY_MS});
  const rough = await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  await slider.focus();
  await page.keyboard.press('End');
  await expect(page.getByText(/50 circles capture/)).toBeVisible({timeout: READY_MS});
  await page.locator(CANVAS).scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute('aria-valuetext', '100% drawn with 50 circles', {timeout: READY_MS});
  expect(await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())).not.toBe(rough);
});

test('click and Space pause the drawing, and leaving the screen suspends it', async ({page}) => {
  await page.goto('/examples/epicycles');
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
  await page.getByRole('heading', {name: 'Split the logo into circles with Python'}).scrollIntoViewIfNeeded();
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
