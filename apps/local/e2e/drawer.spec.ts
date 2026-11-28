import type {Page} from '@playwright/test';

import {gotoHydrated, openNotebookText, waitForHydration} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type Frame = {
  readonly at: number;
  readonly early: number | undefined;
  readonly earlyWidth: number | undefined;
  readonly app: number | undefined;
};

type TraceReader = {
  readonly readIsStill: () => boolean;
  readonly snapshot: () => readonly Frame[];
  readonly stop: () => void;
};

type DrawerWindow = Window & {drawerTrace?: TraceReader};

/*
 * Constants.
 */

const VIEWPORT = {width: 390, height: 700};
const DRAWER_LABEL = 'Your notebooks';
const EARLY_SELECTOR = '#notebooks-sidebar';
const EARLY_OPEN_SELECTOR = 'html[data-sidebar-drawer]';
const DRAWER_CODE_PATTERN = /SidebarDrawer[^/]*\.(tsx|js)/;

/** Hydration can finish before the cold native drawer module arrives. */
const NATIVE_HANDOFF_MS = 30_000;

/** Text and border antialiasing can differ without a surface or position changing. */
const ANTIALIASING_NOISE = 32;

/** The final scroll also removes the drawer, so its last recorded edge can precede it slightly. */
const OFFSCREEN_SLACK = 8;

/** Longer than either native scroll, including uneven frames during hydration. */
const SLIDE_MS = 1500;
const SLIDE_RATIOS = {least: 0.6, most: 1.6};
const NOTEBOOK = `---
typerion: 1
title: Drawer sample
summary: A kept row for the real drawer handoff.
---
`;

/*
 * Tests.
 */

// Compare the same grayscale text rendering before and after the drawer becomes a composited layer.
test.use({
  hasTouch: true,
  viewport: VIEWPORT,
  reducedMotion: 'no-preference',
  launchOptions: {args: ['--disable-lcd-text']}
});

test('an early touch opens the drawer and the native drawer takes over without leaving the page inert', async ({
  page
}) => {
  const code = await holdAppCode(page);
  try {
    await page.goto('/', {waitUntil: 'commit'});
    await page.getByRole('button', {name: 'Show sidebar', exact: true}).tap();
    const early = page.locator(EARLY_SELECTOR);
    const content = page.getByRole('main', {includeHidden: true}).locator('..');
    await expect(early).toBeVisible();
    await expect(early.getByRole('button', {name: 'Hide sidebar', exact: true})).toBeVisible();
    await expect(content).toHaveAttribute('inert', '');
    code.resolve();
    await expect(page.getByRole('dialog', {name: DRAWER_LABEL, exact: true})).toBeVisible({
      timeout: NATIVE_HANDOFF_MS
    });
    await expect(page.locator(EARLY_OPEN_SELECTOR)).toHaveCount(0);
    await expect(content).not.toHaveAttribute('inert', '');
  } finally {
    code.resolve();
  }
});

test('Escape and the close button dismiss the early drawer and hydration keeps it closed', async ({page}) => {
  const code = await holdAppCode(page);
  try {
    await page.goto('/', {waitUntil: 'commit'});
    const toggle = page.getByRole('button', {name: 'Show sidebar', exact: true});
    const early = page.locator(EARLY_SELECTOR);
    await toggle.tap();
    await expect(early).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(early).toBeHidden();
    await toggle.tap();
    await expect.poll(async () => (await early.boundingBox())?.x).toBe(0);
    await early.getByRole('button', {name: 'Hide sidebar', exact: true}).tap();
    await expect(early).toBeHidden();
    await expect(page.getByRole('main', {includeHidden: true}).locator('..')).not.toHaveAttribute(
      'inert',
      ''
    );
    code.resolve();
    await waitForHydration(page);
    await expect(page.getByRole('dialog', {name: DRAWER_LABEL, exact: true})).toHaveCount(0);
  } finally {
    code.resolve();
  }
});

test('the early drawer slides monotonically in and out at the native drawer speed', async ({page}) => {
  await gotoHydrated(page, '/');
  const toggle = page.getByRole('button', {name: 'Show sidebar', exact: true});
  const appIn = await traceSlide(page, () => toggle.tap());
  const appOut = await traceSlide(page, () =>
    page
      .getByRole('dialog', {name: DRAWER_LABEL, exact: true})
      .getByRole('button', {name: 'Hide sidebar', exact: true})
      .tap()
  );
  const code = await holdAppCode(page);
  try {
    await page.goto('/', {waitUntil: 'commit'});
    const earlyIn = await traceSlide(page, () => toggle.tap());
    const earlyOut = await traceSlide(page, () => page.keyboard.press('Escape'));
    for (const [early, app] of [
      [earlyIn, appIn],
      [earlyOut, appOut]
    ] as const) {
      const edges = early.flatMap(frame => (frame.early === undefined ? [] : [frame.early]));
      const width = early.find(frame => frame.early !== undefined)?.earlyWidth;
      const first = edges.at(0);
      const last = edges.at(-1);
      if (width === undefined || first === undefined || last === undefined) {
        throw new Error('The early drawer has no measured slide.');
      }
      expect(Math.min(first, last)).toBeLessThanOrEqual(-width + OFFSCREEN_SLACK);
      expect(Math.max(first, last)).toBe(0);
      expect(checkIsMonotonic(edges)).toBe(true);
      const ratio = computeSlideMs(early, 'early') / computeSlideMs(app, 'app');
      expect(ratio).toBeGreaterThan(SLIDE_RATIOS.least);
      expect(ratio).toBeLessThan(SLIDE_RATIOS.most);
    }
  } finally {
    code.resolve();
  }
});

test('native entry stays behind the early edge and takes its settled place during handoff', async ({
  page
}) => {
  const code = await holdAppCode(page);
  try {
    await page.goto('/', {waitUntil: 'commit'});
    const frames = await traceSlide(page, async () => {
      await page.getByRole('button', {name: 'Show sidebar', exact: true}).tap();
      code.resolve();
      await expect(page.locator(EARLY_OPEN_SELECTOR)).toHaveCount(0, {timeout: NATIVE_HANDOFF_MS});
    });
    expect(checkIsMonotonic(frames.flatMap(frame => (frame.early === undefined ? [] : [frame.early])))).toBe(
      true
    );
    for (const frame of frames) {
      if (frame.early !== undefined && frame.app !== undefined) {
        expect(frame.app).toBeLessThanOrEqual(frame.early);
      }
    }
    const handedOver = frames.findIndex(frame => frame.early === undefined && frame.app !== undefined);
    expect(frames[handedOver - 1]?.early).toBe(0);
    for (const frame of frames.slice(handedOver)) {
      expect(frame.app).toBe(0);
    }
  } finally {
    code.resolve();
  }
});

test('keyboard focus on one of two same-titled notebooks moves to that notebook in the native drawer', async ({
  page
}) => {
  await openNotebookText(page, 'first.typerion.md', NOTEBOOK);
  await openNotebookText(page, 'second.typerion.md', NOTEBOOK);
  const drawerCode = Promise.withResolvers<void>();
  await page.route(DRAWER_CODE_PATTERN, async route => {
    await drawerCode.promise;
    await route.fallback();
  });
  const code = await holdAppCode(page);
  try {
    await page.goto('/', {waitUntil: 'commit'});
    await page.getByRole('button', {name: 'Show sidebar', exact: true}).focus();
    await page.keyboard.press('Enter');
    code.resolve();
    await waitForHydration(page);
    const rows = page.locator(EARLY_SELECTOR).getByRole('link', {name: 'Drawer sample', exact: true});
    await expect(rows).toHaveCount(2);
    await rows.nth(1).focus();
    const href = await rows.nth(1).getAttribute('href');
    drawerCode.resolve();
    await expect(page.locator(EARLY_OPEN_SELECTOR)).toHaveCount(0, {timeout: NATIVE_HANDOFF_MS});
    await expect(
      page.getByRole('dialog', {name: DRAWER_LABEL, exact: true}).locator(`a[href="${href}"]`)
    ).toBeFocused();
  } finally {
    code.resolve();
    drawerCode.resolve();
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the ${colorScheme} drawer keeps its real appearance across lazy native handoff`, async ({
    page
  }, testInfo) => {
    await page.emulateMedia({colorScheme});
    await openNotebookText(page, 'drawer-sample.typerion.md', NOTEBOOK);
    const drawerCode = Promise.withResolvers<void>();
    await page.route(DRAWER_CODE_PATTERN, async route => {
      await drawerCode.promise;
      await route.fallback();
    });
    const code = await holdAppCode(page);
    try {
      await page.goto('/', {waitUntil: 'commit'});
      await page.getByRole('button', {name: 'Show sidebar', exact: true}).tap();
      code.resolve();
      await waitForHydration(page);
      const early = page.locator(EARLY_SELECTOR);
      await expect(early.getByRole('button', {name: /^More for/})).toBeVisible();
      await expect.poll(async () => (await early.boundingBox())?.x).toBe(0);
      await page.evaluate(() => document.fonts.ready);
      const before = await page.screenshot({
        path: testInfo.outputPath(`drawer-${colorScheme}-early.png`),
        animations: 'disabled',
        caret: 'hide'
      });
      drawerCode.resolve();
      await expect(page.locator(EARLY_OPEN_SELECTOR)).toHaveCount(0);
      const after = await page.screenshot({
        path: testInfo.outputPath(`drawer-${colorScheme}-native.png`),
        animations: 'disabled',
        caret: 'hide'
      });
      expect(await compareImages(page, before, after)).toBeLessThan(ANTIALIASING_NOISE);
    } finally {
      code.resolve();
      drawerCode.resolve();
    }
  });
}

/*
 * Helpers.
 */

/** @sideEffect Holds external app scripts, leaving the server's inline bootstrap and styles usable. */
async function holdAppCode(page: Page): Promise<{readonly resolve: () => void}> {
  const code = Promise.withResolvers<void>();
  await page.route('**/*', async route => {
    if (route.request().resourceType() === 'script') {
      await code.promise;
    }
    await route.fallback();
  });
  return code;
}

/** @sideEffect Samples native frame edges around `act`, then stops the sampler after the drawer rests. */
async function traceSlide(page: Page, act: () => Promise<void>): Promise<readonly Frame[]> {
  await page.evaluate(slideMs => {
    const browser = window as DrawerWindow;
    browser.drawerTrace?.stop();
    const frames: Frame[] = [];
    let stillSince = performance.now();
    let nextFrame = 0;
    // Both renderers use the same laid-out, rounded edge throughout the handoff.
    function readEdge(box: DOMRect | undefined): number | undefined {
      if (box === undefined || box.width === 0) {
        return undefined;
      }
      return Math.round(box.left);
    }
    const step = (): void => {
      const earlyBox = document.documentElement.hasAttribute('data-sidebar-drawer')
        ? document.getElementById('notebooks-sidebar')?.getBoundingClientRect()
        : undefined;
      const appBox = document.querySelector('[role="dialog"]')?.getBoundingClientRect();
      const last = frames.at(-1);
      const frame = {
        at: performance.now(),
        early: readEdge(earlyBox),
        earlyWidth: earlyBox?.width,
        app: readEdge(appBox)
      };
      // The mutable buffer stays private to this recorder. Only its final snapshot crosses the page boundary.
      frames.push(frame);
      if (last === undefined || last.early !== frame.early || last.app !== frame.app) {
        stillSince = frame.at;
      }
      nextFrame = requestAnimationFrame(step);
    };
    browser.drawerTrace = {
      readIsStill: () => performance.now() - stillSince > slideMs,
      snapshot: () => [...frames],
      stop: () => cancelAnimationFrame(nextFrame)
    };
    nextFrame = requestAnimationFrame(step);
  }, SLIDE_MS);
  try {
    await act();
    // The owned recorder is already queued, so this acknowledges a sample after `act` completes.
    await page.evaluate(() => {
      const sampled = Promise.withResolvers<void>();
      requestAnimationFrame(() => sampled.resolve());
      return sampled.promise;
    });
    await page.waitForFunction(() => (window as DrawerWindow).drawerTrace?.readIsStill() === true);
    return await page.evaluate(() => {
      const trace = (window as DrawerWindow).drawerTrace;
      if (trace === undefined) {
        throw new Error('The drawer frame recorder is missing.');
      }
      return trace.snapshot();
    });
  } finally {
    await page.evaluate(() => {
      const browser = window as DrawerWindow;
      browser.drawerTrace?.stop();
      delete browser.drawerTrace;
    });
  }
}

/** Elapsed native motion, including its first changing frame. */
function computeSlideMs(frames: readonly Frame[], drawer: 'early' | 'app'): number {
  let first: number | undefined;
  let last: number | undefined;
  for (let index = 1; index < frames.length; index += 1) {
    const before = frames[index - 1];
    const current = frames[index];
    if (before !== undefined && current !== undefined && before[drawer] !== current[drawer]) {
      first ??= before.at;
      last = current.at;
    }
  }
  if (first === undefined || last === undefined || last <= first) {
    throw new Error(`The ${drawer} drawer has no measured native motion.`);
  }
  return last - first;
}

function checkIsMonotonic(values: readonly number[]): boolean {
  let hasRisen = false;
  let hasFallen = false;
  let previous: number | undefined;
  for (const value of values) {
    if (previous !== undefined) {
      hasRisen ||= value > previous;
      hasFallen ||= value < previous;
    }
    if (hasRisen && hasFallen) {
      return false;
    }
    previous = value;
  }
  return true;
}

/**
 * Largest single-channel difference, preserving the PoC's text-antialiasing allowance.
 * @sideEffect Decodes screenshots through browser canvas.
 */
async function compareImages(page: Page, first: Buffer, second: Buffer): Promise<number> {
  return page.evaluate(
    async ([one, two]) => {
      const read = async (base64: string) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
        try {
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const context = canvas.getContext('2d');
          if (context === null) {
            throw new Error('This browser has no 2D canvas.');
          }
          context.drawImage(bitmap, 0, 0);
          return {
            width: bitmap.width,
            height: bitmap.height,
            data: context.getImageData(0, 0, bitmap.width, bitmap.height).data
          };
        } finally {
          bitmap.close();
        }
      };
      const [a, b] = await Promise.all([read(one), read(two)]);
      if (a.width !== b.width || a.height !== b.height) {
        throw new Error('The drawer screenshots have different dimensions.');
      }
      let largest = 0;
      for (let index = 0; index < a.data.length; index += 1) {
        largest = Math.max(largest, Math.abs(a.data[index]! - b.data[index]!));
      }
      return largest;
    },
    [first.toString('base64'), second.toString('base64')] as const
  );
}
