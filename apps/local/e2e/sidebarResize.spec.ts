import type {Page, Route} from '@playwright/test';

import {
  gotoHydrated,
  openNotebookText,
  openSidebar,
  waitForHydration,
  waitForRuntimeIdle
} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type ResizeWork = {entries: number; targets: number};
type ResizeWindow = Window & {resizeWork?: ResizeWork};

/*
 * Constants.
 */

const DRAG_STEPS = 16;
const ROWS = Array.from(
  {length: 6},
  (_, index) => `${index + 1},Station ${index + 1},${'Wide output '.repeat(12)}`
).join('\n');
const NOTEBOOK = `---
typerion: 1
title: Sidebar resize
---

\`\`\`csv {#stations}
value,station,description
${ROWS}
\`\`\`

\`\`\`ts {#chart read=output}
import {rows} from 'cell:stations';
import {chart} from 'typerion:view';
chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: rows},
  mark: 'bar',
  encoding: {
    x: {field: 'station', type: 'nominal'},
    y: {field: 'value', type: 'quantitative'}
  }
});
\`\`\`
`;

/*
 * Tests.
 */

test('drag, keyboard, snap and peek preserve the notebook and its resize work', async ({page, isMobile}) => {
  if (isMobile) {
    await gotoHydrated(page, '/');
    await expect(page.getByRole('separator', {name: 'Resize sidebar'})).toHaveCount(0);
    const sidebar = await openSidebar(page);
    await expect(sidebar).toHaveAttribute('role', 'dialog');
    await expect(page.locator('html')).not.toHaveAttribute('data-sidebar-peek');
    await page.keyboard.press('Escape');
    await expect(sidebar).toBeHidden();
    return;
  }
  await page.setViewportSize({width: 1440, height: 960});
  await page.addInitScript(watchResizeWork);
  const errors = new Set<string>();
  await openNotebookText(
    page,
    'peek-destination.typerion.md',
    '---\ntyperion: 1\ntitle: Peek destination\n---\n\n<!-- cell note -->\nOpened from the sidebar.\n'
  );
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  const destination = new URL(page.url()).pathname;
  await openNotebookText(page, 'sidebar-resize.typerion.md', NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell chart', exact: true}).click();
  await expect(
    page.frameLocator('iframe[title="Figure of cell chart"]').locator('[data-display]')
  ).toBeVisible();
  await waitForRuntimeIdle(page);
  await page.evaluate(() => document.fonts.ready);
  await openSidebar(page);
  page.on('pageerror', error => errors.add(error.message));
  const handle = page.getByRole('separator', {name: 'Resize sidebar'});
  await handle.focus();
  await page.keyboard.press('End');
  await expect(handle).toHaveAttribute('aria-valuenow', '420');
  await page.keyboard.press('ArrowLeft');
  await expect(handle).toHaveAttribute('aria-valuenow', '404');
  await page.keyboard.press('Home');
  await expect(handle).toHaveAttribute('aria-valuenow', '232');
  await expect(handle).toBeFocused();

  const resizeLimits = await Promise.all(
    page.frames().map(async frame => {
      const targets = await frame.evaluate(() => {
        const work = (window as ResizeWindow).resizeWork;
        if (work === undefined) {
          return 0;
        }
        work.entries = 0;
        return work.targets;
      });
      return {frame, maxEntries: targets * (DRAG_STEPS + 3)};
    })
  );
  const scroll = await page.evaluate(() => ({x: scrollX, y: scrollY}));
  await dragTo(page, 420);
  await expect(handle).toHaveAttribute('aria-valuenow', '420');
  await waitForRuntimeIdle(page);
  for (const {frame, maxEntries} of resizeLimits) {
    const entries = await frame.evaluate(() => (window as ResizeWindow).resizeWork?.entries ?? 0);
    expect(entries).toBeLessThanOrEqual(maxEntries);
  }
  expect(await page.evaluate(() => ({x: scrollX, y: scrollY}))).toEqual(scroll);
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('');
  expect(errors).toEqual(new Set());

  await dragTo(page, 78, 'held');
  await expect(handle).toHaveAttribute('aria-valuenow', '232');
  await expect(page.locator('html')).toHaveAttribute('data-sidebar', 'open');
  await page.mouse.move(76, 360);
  await expect(page.locator('html')).toHaveAttribute('data-sidebar', 'closed');
  await page.mouse.up();
  await expect(handle).toHaveCount(0);
  const boxes = await readNotebookBoxes(page);
  const trigger = page.getByRole('button', {name: 'Show sidebar', exact: true});
  await hoverSidebarToggle(page);
  await expect(page.locator('html')).toHaveAttribute('data-sidebar-peek', '');
  await expect(trigger).toHaveAttribute('data-selected', '');
  await expect(page.locator('#notebooks-sidebar')).not.toHaveAttribute('aria-hidden');
  expect(await readNotebookBoxes(page)).toEqual(boxes);
  await page.mouse.move(900, 100);
  await expect(page.locator('html')).not.toHaveAttribute('data-sidebar-peek');
  expect(await readNotebookBoxes(page)).toEqual(boxes);
  await hoverSidebarToggle(page);
  await page.locator('#notebooks-sidebar a').filter({hasText: 'Peek destination'}).click();
  await expect(page).toHaveURL(destination);
  await expect(page.locator('html')).not.toHaveAttribute('data-sidebar-peek');
  await openSidebar(page);
  await expect(handle).toHaveAttribute('aria-valuenow', '232');
  await checkFirstPaintWidths(page);
  for (const width of [232, 420]) {
    await handle.focus();
    await page.keyboard.press(width === 232 ? 'Home' : 'End');
    await page.locator('#notebooks-sidebar').getByRole('button', {name: 'Settings', exact: true}).click();
    await expect(page.getByRole('menuitem', {name: 'Keyboard shortcuts', exact: true})).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'Hide sidebar', exact: true}).click();
    await page.mouse.move(900, 100);
    await hoverSidebarToggle(page);
    const sidebar = page.locator('#notebooks-sidebar');
    await expect(sidebar).toHaveCSS('width', `${width}px`);
    const before = await readNotebookBoxes(page);
    await sidebar.locator('button[aria-label="Settings"]').click();
    const shortcut = page.getByRole('menuitem', {name: 'Keyboard shortcuts', exact: true});
    await expect(shortcut).toBeVisible();
    await shortcut.hover();
    await expect(page.locator('html')).toHaveAttribute('data-sidebar-peek', '');
    expect(await readNotebookBoxes(page)).toEqual(before);
    await shortcut.click();
    await expect(page.getByRole('dialog', {name: 'Keyboard shortcuts', exact: true})).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-sidebar-peek');
    await page.keyboard.press('Escape');
    await page.mouse.move(900, 100);
    await openSidebar(page);
    await expect(handle).toHaveAttribute('aria-valuenow', String(width));
  }
});

/*
 * Helpers.
 */

/** @sideEffect Lets the panel replace the header button under the real pointer. */
async function hoverSidebarToggle(page: Page): Promise<void> {
  const box = (await page.getByRole('button', {name: 'Show sidebar', exact: true}).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

/** @sideEffect Reloads with app scripts held so first-paint geometry is measured before hydration. */
async function checkFirstPaintWidths(page: Page): Promise<void> {
  for (const width of [232, 288, 420]) {
    await page.evaluate(width => localStorage.setItem('typerion:sidebar', `open:${width}`), width);
    const scripts = Promise.withResolvers<void>();
    const hold = async (route: Route): Promise<void> => {
      if (route.request().resourceType() === 'script') {
        await scripts.promise;
      }
      await route.continue();
    };
    await page.route('**/*', hold);
    try {
      await page.reload({waitUntil: 'commit'});
      await expect(page.locator('#notebooks-sidebar')).toHaveCSS('width', `${width}px`);
      const first = (await page.getByRole('main').boundingBox())!;
      scripts.resolve();
      await waitForHydration(page);
      await expect(page.locator('[data-draft-title] button')).toBeEnabled();
      await expect(page.getByRole('main')).toBeVisible();
      const hydrated = (await page.getByRole('main').boundingBox())!;
      expect({left: hydrated.x, width: hydrated.width}).toEqual({left: first.x, width: first.width});
    } finally {
      scripts.resolve();
      await page.unroute('**/*', hold);
    }
  }
}

/** @sideEffect Drags the real separator and optionally keeps the pointer down to inspect snapping. */
async function dragTo(page: Page, x: number, release: 'released' | 'held' = 'released'): Promise<void> {
  const box = (await page.getByRole('separator', {name: 'Resize sidebar'}).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, 360);
  await page.mouse.down();
  await page.mouse.move(x, 360, {steps: DRAG_STEPS});
  if (release === 'released') {
    await page.mouse.up();
  }
}

async function readNotebookBoxes(page: Page) {
  return page
    .locator('main, [data-page-bar], [data-cell]')
    .evaluateAll(elements => elements.map(element => element.getBoundingClientRect().toJSON()));
}

/** @sideEffect Counts real observer work in the page and every sandbox, without a wall-clock budget. */
function watchResizeWork(): void {
  const work: ResizeWork = {entries: 0, targets: 0};
  (window as ResizeWindow).resizeWork = work;
  const NativeObserver = window.ResizeObserver;
  window.ResizeObserver = class extends NativeObserver {
    private readonly targets = new Set<Element>();
    constructor(callback: ResizeObserverCallback) {
      super((entries, observer) => {
        work.entries += entries.length;
        callback(entries, observer);
      });
    }
    override observe(target: Element, options?: ResizeObserverOptions): void {
      if (!this.targets.has(target)) {
        this.targets.add(target);
        work.targets += 1;
      }
      super.observe(target, options);
    }
  };
}
