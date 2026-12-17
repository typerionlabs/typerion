import type {Page} from '@playwright/test';

import {readSavedStatus, gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type Box = {readonly x: number; readonly y: number; readonly width: number; readonly height: number};

type BoxWindow = Window & {boxSamples?: Record<string, Box[]>};

/*
 * Constants.
 */

/**
 * Holding the sandbox's Python and R workers keeps those cells from ever running, so all a Python or R
 * cell of the copy shows is what it carried.
 */
const LANGUAGE_WORKERS = /localhost:\d+\/assets\/(pythonWorker|rWorker)-/;

/** A carried drawing comes from a file this browser keeps, never from a run. */
const CARRIED_DRAW_MS = 20_000;

/** Sub-pixel rounding of the cells above moves a box by a pixel at most, which no one sees. */
const MAX_DRIFT_PX = 1;

const PLOTLY = 'figure[data-display-cell="series-plotly"]';
const MATPLOTLIB = 'figure[data-display-cell="series-matplotlib"]';

/** The cells whose boxes must hold still while a copy opens, each sampled every frame. */
const SAMPLED = [
  '[data-cell="series-matplotlib"]',
  '[data-cell="series-plotly"]',
  '[data-cell="picked-series"]',
  MATPLOTLIB,
  PLOTLY
] as const;

/*
 * Tests.
 */

test.beforeEach(async ({context}) => {
  await context.route(LANGUAGE_WORKERS, () => undefined);
});

test("a copy of Charts opens on its source's charts and tables, holding still, before any run", async ({
  page,
  isMobile
}) => {
  await page.addInitScript(sampleBoxes, SAMPLED);
  await copyExample(page, '/examples/charts', isMobile);
  for (const selector of [MATPLOTLIB, PLOTLY]) {
    const figure = page.locator(selector);
    await figure.evaluate(element => element.scrollIntoView({block: 'center'}));
    await expect(figure).toHaveAttribute('data-display-state', 'ready', {timeout: CARRIED_DRAW_MS});
  }
  const table = page.getByRole('region', {name: 'Output of cell picked-series', exact: true});
  await expect(table.getByRole('table')).toContainText('cloudy');
  await expect(page.getByRole('region', {name: 'Output of cell series-plotly', exact: true})).toContainText(
    'plotly_series'
  );
  const samples = await page.evaluate(() => (window as BoxWindow).boxSamples ?? {});
  for (const selector of SAMPLED) {
    const boxes = samples[selector] ?? [];
    const last = boxes.at(-1)!;
    for (const box of boxes) {
      expect(Math.abs(box.y - last.y), selector).toBeLessThanOrEqual(MAX_DRIFT_PX);
      expect(Math.abs(box.height - last.height), selector).toBeLessThanOrEqual(MAX_DRIFT_PX);
      expect(box.width, selector).toBe(last.width);
    }
  }
});

test('a copy shows its text values before any run, and keeps every carried result through a reload', async ({
  page,
  isMobile
}) => {
  await copyExample(page, '/examples/exoplanets', isMobile);
  const text = page.getByRole('article', {name: 'Cell count', exact: true});
  await expect(text).toContainText('This snapshot contains 6451 planets');
  await page.reload();
  await expect(text).toContainText('This snapshot contains 6451 planets');
});

test('editing a copied cell marks its carried result, and a reload never shows it as current', async ({
  page,
  isMobile
}) => {
  await copyExample(page, '/examples/charts', isMobile);
  const output = page.getByRole('region', {name: 'Output of cell series-plotly', exact: true});
  await expect(output).toContainText('plotly_series');
  const source = page.getByRole('textbox', {name: 'Source of cell series-plotly', exact: true});
  // The editor replaces its read-only stand-in as soon as its code loads, which can be mid-press. A
  // reader presses the source in whichever form it has, and either press must land in the editor.
  await page.getByRole('region', {name: 'Source of cell series-plotly', exact: true}).or(source).click();
  await expect(source).toBeFocused();
  await source.press('ControlOrMeta+End');
  await source.pressSequentially('\nchanged = 1');
  await expect(output).toHaveAccessibleDescription('This cell’s code changed since this output was made.');
  const saved = readSavedStatus(page, {isMobile});
  if (isMobile) {
    await expect(saved).toBeAttached();
  } else {
    await expect(saved).toBeVisible();
  }
  await page.reload();
  await expect(source).toContainText('changed = 1');
  await expect(output).not.toContainText('plotly_series');
});

/*
 * Helpers.
 */

/**
 * Opens the example and presses Edit a copy, as a phone's folded bar or a desktop offers it, then waits
 * for the copy's editor.
 * @sideEffect Navigates and creates a notebook.
 */
async function copyExample(page: Page, path: string, isMobile: boolean): Promise<void> {
  await gotoHydrated(page, path);
  if (isMobile) {
    await page.getByRole('button', {name: 'More actions', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Edit a copy', exact: true}).click();
  } else {
    await page.getByRole('button', {name: 'Edit a copy', exact: true}).click();
  }
  await page.waitForURL(url => url.pathname.endsWith('/edit'));
  // The reader's article stays mounted, hidden, until the editor replaces it.
  await expect(page.locator('[data-draft-cells]')).toBeVisible();
}

/** Runs in the page: records each selector's box in the cell list, on every frame once it exists. */
function sampleBoxes(selectors: readonly string[]): void {
  const samples: Record<string, Box[]> = {};
  (window as BoxWindow).boxSamples = samples;
  const sample = (): void => {
    if (location.pathname.endsWith('/edit')) {
      const list = document.querySelector('[data-draft-cells], [data-pending-cells]');
      for (const selector of selectors) {
        const element = list?.querySelector(selector);
        if (list !== null && list !== undefined && element !== null && element !== undefined) {
          const origin = list.getBoundingClientRect();
          const {x, y, width, height} = element.getBoundingClientRect();
          const box = {
            x: Math.round(x - origin.x),
            y: Math.round(y - origin.y),
            width: Math.round(width),
            height: Math.round(height)
          };
          const kept = samples[selector] ?? [];
          if (JSON.stringify(kept.at(-1)) !== JSON.stringify(box)) {
            samples[selector] = [...kept, box];
          }
        }
      }
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}
