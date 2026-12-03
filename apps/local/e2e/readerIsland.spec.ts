import {chromium} from '@playwright/test';
import type {Browser, BrowserContext, Locator, Page, Route} from '@playwright/test';
import {cacheTestAssets} from '@typerionlabs/config/testAssets';
import {recordPage} from '@typerionlabs/run/record';

import {BASE_URL, E2E_PORT} from '../playwright.config.ts';
import {LANGUAGE_LOAD_MS, waitForRuntimeIdle} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type Box = {readonly x: number; readonly y: number; readonly width: number; readonly height: number};

type IslandWindow = Window & {
  islandShifts?: {value: number; hadRecentInput: boolean; sources: string[]}[];
  islandNodes?: Partial<Record<'painted' | 'live', Element[]>>;
  islandBoxes?: Box[];
  hostPage?: {readonly renders: number; readonly isPressed: boolean};
  islandValues?: string[];
};

/** The island's code, held back until a test lets it load. */
type HeldCode = {readonly requested: Promise<void>; readonly release: () => Promise<void>};

/*
 * Constants.
 */

const PAINT_PATH = '/__reader-island/paint';
const PAGE_PATH = '/__reader-island/page';
/** Where the host page fetches the island's markup on a client-side navigation. */
const ISLAND_HTML_PATH = '/__reader-island/html';
/** Where the test serves the record's files, by hash, as a host serves a published page's. */
const RECORD_FILES_PATH = '/__reader-island/files/';
/** The app's sandboxes take the port after its own, under any `*.localhost` name. */
const SANDBOX_ORIGIN = `http://island.localhost:${E2E_PORT + 1}`;
const RECORD_TIMEOUT_MS = 60_000;

/** The module that takes over the island's markup, which nothing on the page loads before it starts. */
const ISLAND_CODE = '**/packages/editor/src/readerIslandRoot.tsx*';

/** What only a live reader loads: its components, its runtime and its controls. */
const READER_MODULES =
  /\/packages\/(?:editor\/src\/(?:NotebookReader|NotebookArticle|ReadCell|CellControls)\.tsx|runtime\/src\/|ui\/src\/Slider\.tsx)/;

/** Pyodide's own files, which a page loads only to run a Python cell. */
const PYTHON_ENGINE = /pyodide/i;

/** What the dev server's client logs when its live-reload socket can't connect. */
const DEV_SERVER_NOISE = /\[vite\]|WebSocket|Vite server/;

/** A shift any larger is a move a person would see. */
const MAX_LAYOUT_SHIFT = 0.01;

/** The spike's slow phone: a 150 ms round trip at 1.6 Mbps down, and a CPU four times slower. */
const PHONE = {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true} as const;
const SLOW_NETWORK = {latency: 150, downloadThroughput: 200_000, uploadThroughput: 93_750, offline: false};
const SLOW_CPU_RATE = 4;

const LONG_PROSE = Array.from({length: 60}, (_, index) => `Paragraph ${index} of the brewing notes.`).join(
  '\n\n'
);

const NOTEBOOK = `---
typerion: 1
title: 'A reader island'
summary: 'Controls a person can reach before the page is live.'
---

<!-- cell intro -->

## Brewing

Every control here works before the page's code arrives.

\`\`\`ts {#controls read="code output"}
import {choice, number, slider, text, toggle} from 'typerion:input';

export const strength = slider({label: 'Strength', min: 0, max: 20, value: 10, step: 1});
export const cups = number({label: 'Cups', value: 3, min: 0, max: 50, step: 1});
export const name = text({label: 'Name', value: 'milo'});
export const isIced = toggle({label: 'Iced', value: false});
export const roast = choice({label: 'Roast', options: ['Light', 'Medium', 'Dark'], value: 'Medium'});
export const origin = choice({
  label: 'Origin',
  options: ['Brazil', 'Colombia', 'Ethiopia', 'Kenya', 'Peru', 'Sumatra', 'Yemen'],
  value: 'Kenya'
});
export const level = strength.get();
export const summary = \`\${name.get()}: \${cups.get()} cups at \${level}, \${roast.get()} \${origin.get()}, \${isIced.get() ? 'iced' : 'hot'}\`;
\`\`\`

<!-- cell said -->

Brew: \${cell.controls.summary}.

\`\`\`ts {#strengths read="output"}
import {level} from 'cell:controls';
import {chart} from 'typerion:view';

chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{part: 'coffee', amount: level}, {part: 'water', amount: 20 - level}]},
  mark: 'bar',
  encoding: {x: {field: 'part', type: 'nominal'}, y: {field: 'amount', type: 'quantitative'}},
  height: 160
});
\`\`\`

<!-- cell notes -->

${LONG_PROSE}

\`\`\`ts {#later}
import {summary} from 'cell:controls';
export const shouted = summary.toUpperCase();
\`\`\`

\`\`\`ts {#dose read="output"}
import {slider} from 'typerion:input';

export const dose = slider({label: 'Dose', min: 0, max: 40, value: 27, step: 1});
export const doseLevel = dose.get();
\`\`\`

<!-- cell dosed -->

Dose now \${cell.dose.doseLevel}.

<!-- cell more -->

${LONG_PROSE}

\`\`\`python {#tally}
from cell.controls import cups

total = cups * 2
__all__ = ['total']
\`\`\`
`;

/** Enough presses of Tab to cross the host's button and the code above the first control. */
const MAX_TABS = 12;

const RECORDED_SUMMARY = 'Brew: milo: 3 cups at 10, Medium Kenya, hot.';

/*
 * Tests.
 */

let islandDocument = '';

/** The island's markup alone, which a client-side navigation fetches. */
let islandHtml = '';

/** The record's files by hash, which the test serves as a host serves a published page's. */
let recordFiles: ReadonlyMap<string, string> = new Map();

test.beforeAll(async ({browser}) => {
  test.setTimeout(LANGUAGE_LOAD_MS + RECORD_TIMEOUT_MS);
  // Every reader project consumes a Chromium-produced record, as published readers do.
  const shouldLaunchRecorder = browser.browserType().name() !== 'chromium';
  const recorder = shouldLaunchRecorder ? await chromium.launch({channel: 'chromium'}) : browser;
  try {
    const painted = await paintIslandPage(recorder);
    islandDocument = painted.document;
    islandHtml = painted.html;
    recordFiles = painted.files;
  } finally {
    if (shouldLaunchRecorder) {
      await recorder.close();
    }
  }
});

test('with scripts off, the island is the whole notebook as its record paints it', async ({browser}) => {
  const context = await browser.newContext({javaScriptEnabled: false});
  try {
    const page = await context.newPage();
    await openIsland(page);
    await expect(page.getByRole('heading', {name: 'Brewing', exact: true})).toBeVisible();
    await expect(page.getByText(RECORDED_SUMMARY, {exact: true})).toBeVisible();
    await expect(page.getByRole('slider', {name: 'Strength', exact: true})).toHaveValue('10');
    await expect(page.getByRole('textbox', {name: 'Name', exact: true})).toHaveValue('milo');
    await expect(page.getByRole('textbox', {name: 'Cups, typed', exact: true})).toHaveValue('3');
    await expect(page.getByRole('switch', {name: 'Iced', exact: true})).not.toBeChecked();
    await expect(page.getByRole('radio', {name: 'Medium', exact: true})).toBeChecked();
    await expect(page.getByRole('combobox', {name: 'Origin', exact: true})).toHaveValue('Kenya');
    const chartCell = page.getByRole('listitem', {name: 'Cell strengths', exact: true});
    expect((await chartCell.boundingBox())?.height).toBeGreaterThan(160);
  } finally {
    await context.close();
  }
});

test('the island goes live on its own root, inside a host that keeps rendering, and nothing moves', async ({
  page
}) => {
  await watchShifts(page.context());
  await expectStableIslandLoad(page);
});

test('on a slow phone the island goes live and runs without moving anything', async ({browser}) => {
  test.slow();
  const context = await browser.newContext({...PHONE, baseURL: BASE_URL});
  try {
    await cacheTestAssets({context});
    await watchShifts(context);
    const page = await context.newPage();
    const session = await context.newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditions', SLOW_NETWORK);
    await session.send('Emulation.setCPUThrottlingRate', {rate: SLOW_CPU_RATE});
    await expectStableIslandLoad(page);
  } finally {
    await context.close();
  }
});

test('a slider dragged before the island is live, and still held as it goes live, ends where it is let go', async ({
  page
}) => {
  const code = await openHeldIsland(page);
  const strength = page.getByRole('slider', {name: 'Strength', exact: true});
  const box = await readBox(strength);
  const pointer = await holdPointer(page);
  const y = box.y + box.height / 2;
  await pointer.down(box.x + box.width * 0.5, y);
  await pointer.move(box.x + box.width * 0.75, y);
  const early = await strength.inputValue();
  expect(early).not.toBe('10');
  await watchValues(page, [strength]);

  await goLive(page, code);
  await expect(strength).toHaveValue(early);
  await pointer.move(box.x + box.width * 0.9, y);
  await pointer.up();
  const final = await strength.inputValue();

  expect(Number(final)).toBeGreaterThan(Number(early));
  await expectSummary(page, `milo: 3 cups at ${final}, Medium Kenya, hot`);
  await expectNoSnapBack(page, ['10']);
  await expectFlagged(page);
});

test('a number typed before the island is live is the number it runs with, and keeps its focus', async ({
  page
}) => {
  const code = await openHeldIsland(page);
  const cups = page.getByRole('textbox', {name: 'Cups, typed', exact: true});
  await press(cups);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('7');
  await watchValues(page, [cups]);

  await goLive(page, code);

  await expect(cups).toBeFocused();
  await expect(cups).toHaveValue('7');
  await page.keyboard.press('Tab');
  await expectSummary(page, 'milo: 7 cups at 10, Medium Kenya, hot');
  await expectNoSnapBack(page, ['3']);
  await expectFlagged(page);
});

test('text typed before the island is live is the text it runs with, and keeps its focus', async ({page}) => {
  const code = await openHeldIsland(page);
  const name = page.getByRole('textbox', {name: 'Name', exact: true});
  await press(name);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('ada');
  await watchValues(page, [name]);

  await goLive(page, code);

  await expect(name).toBeFocused();
  await expect(name).toHaveValue('ada');
  await expectSummary(page, 'ada: 3 cups at 10, Medium Kenya, hot');
  await expectNoSnapBack(page, ['milo']);
  await expectFlagged(page);
});

test('a switch flipped before the island is live shows it at once and runs with it', async ({page}) => {
  const code = await openHeldIsland(page);
  const iced = page.getByRole('switch', {name: 'Iced', exact: true});
  await pressLabel(page, 'Iced');
  await expect(iced).toBeChecked();
  await watchValues(page, [iced]);

  await goLive(page, code);

  await expect(iced).toBeChecked();
  await expectSummary(page, 'milo: 3 cups at 10, Medium Kenya, iced');
  await expectNoSnapBack(page, ['false']);
  await expectFlagged(page);
});

test('a menu choice made before the island is live is the choice it runs with', async ({page}) => {
  const code = await openHeldIsland(page);
  const origin = page.getByRole('combobox', {name: 'Origin', exact: true});
  await origin.selectOption('Peru');
  await watchValues(page, [origin]);

  await goLive(page, code);

  await expect(origin).toHaveValue('Peru');
  await expectSummary(page, 'milo: 3 cups at 10, Medium Peru, hot');
  await expectNoSnapBack(page, ['Kenya']);
  await expectFlagged(page);
});

test('a pill picked before the island is live is the pick it runs with', async ({page}) => {
  const code = await openHeldIsland(page);
  const dark = page.getByRole('radio', {name: 'Dark', exact: true});
  await pressLabel(page, 'Dark');
  await expect(dark).toBeChecked();
  await watchValues(page, [dark]);

  await goLive(page, code);

  await expect(dark).toBeChecked();
  await expectSummary(page, 'milo: 3 cups at 10, Dark Kenya, hot');
  await expectNoSnapBack(page, ['false']);
  await expectFlagged(page);
});

test('several controls changed before the island is live each keep their change, once', async ({page}) => {
  const code = await openHeldIsland(page);
  const strength = page.getByRole('slider', {name: 'Strength', exact: true});
  await strength.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await pressLabel(page, 'Light');
  await pressLabel(page, 'Iced');
  await page.getByRole('combobox', {name: 'Origin', exact: true}).selectOption('Yemen');

  await goLive(page, code);

  await expect(strength).toHaveValue('12');
  await expectSummary(page, 'milo: 3 cups at 12, Light Yemen, iced');
  await expectFlagged(page);
});

test('a control changed and changed back before the island is live leaves every result current', async ({
  page
}) => {
  const code = await openHeldIsland(page);
  await pressLabel(page, 'Iced');
  await pressLabel(page, 'Iced');
  await pressLabel(page, 'Dark');
  await pressLabel(page, 'Medium');

  await goLive(page, code);
  await waitForRuntimeIdle(page);

  await expect(page.getByRole('switch', {name: 'Iced', exact: true})).not.toBeChecked();
  await expect(page.getByRole('radio', {name: 'Medium', exact: true})).toBeChecked();
  await expect(page.getByText(RECORDED_SUMMARY, {exact: true})).toBeVisible();
  await expect(laterOutput(page)).not.toHaveAttribute('aria-describedby');
});

test('an arrow pressed on a slider as the notebook starts is kept, once', async ({page}) => {
  await openIsland(page);
  await expect.poll(() => readHostRenders(page)).toBeGreaterThan(0);
  const strength = page.getByRole('slider', {name: 'Strength', exact: true});

  await strength.focus();
  await page.keyboard.press('ArrowRight');

  await waitForLiveIsland(page);
  await expect(strength).toBeFocused();
  await expect(strength).toHaveValue('11');
  await expectSummary(page, 'milo: 3 cups at 11, Medium Kenya, hot');
});

test('a keyboard reader tabs into the island before it is live and moves a slider that works once live', async ({
  page
}) => {
  const code = await openHeldIsland(page);
  const strength = page.getByRole('slider', {name: 'Strength', exact: true});
  await page.getByRole('button', {name: 'Unrelated', exact: true}).focus();
  const tab = page.context().browser()?.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab';
  for (
    let press = 0;
    press < MAX_TABS && !(await strength.evaluate(input => input === document.activeElement));
    press++
  ) {
    await page.keyboard.press(tab);
  }
  await expect(strength).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');

  await goLive(page, code);
  await expect(strength).toBeFocused();
  await expect(strength).toHaveValue('13');
  await page.keyboard.press('ArrowLeft');

  await expect(strength).toHaveValue('12');
  await expectSummary(page, 'milo: 3 cups at 12, Medium Kenya, hot');
});

test('with reduced motion, early island input goes live without motion', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  const code = await openHeldIsland(page);
  await pressLabel(page, 'Iced');
  await page.evaluate(() => {
    const running: string[] = [];
    (window as IslandWindow).islandValues = running;
    const sample = (): void => {
      for (const animation of document.getAnimations()) {
        const timing = animation.effect?.getComputedTiming();
        // A zero-duration visibility gate can wait without moving any pixels.
        if (
          animation.playState === 'running' &&
          timing !== undefined &&
          Number(timing.activeDuration) > 0 &&
          timing.progress !== null
        ) {
          running.push(String(animation.id || animation.constructor.name));
        }
      }
      requestAnimationFrame(sample);
    };
    sample();
  });

  await goLive(page, code);
  await expectSummary(page, 'milo: 3 cups at 10, Medium Kenya, iced');

  expect(await page.evaluate(() => (window as IslandWindow).islandValues)).toEqual([]);
});

test("the host's document carries the island's markup once, and the island adopts it", async ({page}) => {
  const errors = watchConsoleErrors(page);
  expect(islandDocument.split('aria-label="Cell controls"')).toHaveLength(2);
  // A boundary left pending, behind a script that swaps it in, would make the client draw it again.
  expect(islandHtml).not.toMatch(/<script|<!--\$[!?]-->/);
  const code = await holdIslandCode(page);
  const sandbox = await holdSandbox(page);
  await openIsland(page);
  await noteIslandNodes(page, 'painted');
  await code.requested;
  await code.release();
  await waitForLiveIsland(page);

  await expectSameNodes(page, 'painted');
  await sandbox.release();
  expect(errors).toEqual([]);
});

test('a client-side navigation away from the island and Back shows it live again', async ({page}) => {
  const errors = watchConsoleErrors(page);
  await openIsland(page);
  await waitForLiveIsland(page);
  await page.getByRole('link', {name: 'Other page', exact: true}).click();
  await expect(page.getByText('A page with no notebook.', {exact: true})).toBeVisible();
  await expect(page.locator('[data-reader-island]')).toHaveCount(0);

  await page.goBack();
  await expect(page.getByRole('heading', {name: 'Brewing', exact: true})).toBeVisible();
  await waitForLiveIsland(page);
  const strength = page.getByRole('slider', {name: 'Strength', exact: true});
  await strength.focus();
  await page.keyboard.press('ArrowRight');

  await expectSummary(page, 'milo: 3 cups at 11, Medium Kenya, hot');
  expect(errors).toEqual([]);
});

test('a slider moved before the island is live, in a cell the reader has not reached, runs its cell', async ({
  page
}) => {
  const code = await openHeldIsland(page);
  await moveDoseUnseen(page);

  await goLive(page, code);

  await expectDoseRan(page);
});

test('a slider moved once the island is live, in a cell the reader has not reached, runs its cell', async ({
  page
}) => {
  const code = await openHeldIsland(page);
  await goLive(page, code);

  await moveDoseUnseen(page);

  await expectDoseRan(page);
});

test('a Python cell the reader has not reached keeps its recorded result, flagged, and loads no Python', async ({
  page
}) => {
  const requests = watchRequests(page);
  const code = await openHeldIsland(page);
  const cups = page.getByRole('textbox', {name: 'Cups, typed', exact: true});
  await press(cups);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('7');
  await page.keyboard.press('Tab');

  await goLive(page, code);
  await expectSummary(page, 'milo: 7 cups at 10, Medium Kenya, hot');
  await waitForRuntimeIdle(page);

  const tally = page.getByRole('region', {name: 'Output of cell tally', exact: true});
  await expect(tally).toHaveAccessibleDescription('Input cell controls changed since this output was made.');
  await expect(tally).toContainText('6');
  expect(requests.filter(url => PYTHON_ENGINE.test(url))).toEqual([]);
});

/*
 * Helpers.
 */

/**
 * Records the notebook in a page of its own, then paints the host page's document from the record, as
 * a host's server would.
 * @sideEffect Opens and closes a browser context.
 */
async function paintIslandPage(browser: Browser): Promise<{
  readonly document: string;
  readonly html: string;
  readonly files: ReadonlyMap<string, string>;
}> {
  const context = await browser.newContext({baseURL: BASE_URL});
  try {
    await cacheTestAssets({context});
    await allowLocalNetwork(context);
    await context.route(`**${PAINT_PATH}`, route =>
      route.fulfill({
        contentType: 'text/html',
        body: [
          '<!doctype html><html lang="en"><head><meta charset="utf-8">',
          '<link rel="stylesheet" href="/src/index.css">',
          '<script type="module">',
          "import RefreshRuntime from '/@react-refresh';",
          'RefreshRuntime.injectIntoGlobalHook(window);',
          'window.$RefreshReg$ = () => {};',
          'window.$RefreshSig$ = () => type => type;',
          'window.__vite_plugin_react_preamble_installed__ = true;',
          '</script>',
          '<script type="module" src="/e2e/readerIslandPaint.fixture.tsx"></script>',
          '</head><body></body></html>'
        ].join('')
      })
    );
    const page = await context.newPage();
    await page.goto(PAINT_PATH);
    await page.waitForFunction(() => 'islandPaint' in window);
    await page.evaluate(
      ([text, origin]) => (window as unknown as PaintWindow).islandPaint.record(text, origin),
      [NOTEBOOK, SANDBOX_ORIGIN] as const
    );
    const recorded = await recordPage(page, {runTimeoutMs: LANGUAGE_LOAD_MS});
    expect(recorded.stuck).toEqual([]);
    const painted = await page.evaluate(
      ([record, filesPath]) => (window as unknown as PaintWindow).islandPaint.paint(record, filesPath),
      [recorded, RECORD_FILES_PATH] as const
    );
    return {...painted, files: new Map(recorded.assets)};
  } finally {
    await context.close();
  }
}

type PaintWindow = Window & {
  islandPaint: {
    record: (text: string, origin: string) => Promise<void>;
    paint: (
      recorded: Awaited<ReturnType<typeof recordPage>>,
      filesPath: string
    ) => Promise<{readonly document: string; readonly html: string}>;
  };
};

/**
 * A page the test serves itself has no address on this machine, so Chromium asks before it reaches the
 * app's sandboxes on it, as a public page would. The test's own pages are the app's.
 * @sideEffect Grants `context` the reach.
 */
async function allowLocalNetwork(context: BrowserContext): Promise<void> {
  if (context.browser()?.browserType().name() !== 'chromium') {
    return;
  }
  await context.grantPermissions(['local-network-access'], {origin: BASE_URL});
}

/** @sideEffect Serves the painted host page and opens it. */
async function openIsland(page: Page): Promise<void> {
  await allowLocalNetwork(page.context());
  await page.route(`**${PAGE_PATH}`, route =>
    route.fulfill({contentType: 'text/html', body: islandDocument})
  );
  await page.route(`**${RECORD_FILES_PATH}*`, route => serveRecordFile(route));
  await page.route(`**${ISLAND_HTML_PATH}`, route =>
    route.fulfill({contentType: 'text/html', body: islandHtml})
  );
  await page.goto(`${BASE_URL}${PAGE_PATH}`);
}

/**
 * Holds the notebook's sandbox until `release`, so its runtime starts only once a test has seen the
 * island hydrate. A live result may then replace a recorded one.
 * @sideEffect Routes the page's requests to the sandbox.
 */
async function holdSandbox(page: Page): Promise<HeldCode> {
  return holdRequests(page, `${SANDBOX_ORIGIN}/**`);
}

/**
 * Holds every request for the island's code until `release`.
 * @sideEffect Routes the page's requests for it.
 */
async function holdIslandCode(page: Page): Promise<HeldCode> {
  return holdRequests(page, ISLAND_CODE);
}

/** @sideEffect Holds the page's requests for `pattern` until `release`. */
async function holdRequests(page: Page, pattern: string): Promise<HeldCode> {
  const requested = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  await page.route(pattern, async (route: Route) => {
    requested.resolve();
    await released.promise;
    await route.continue();
  });
  return {
    requested: requested.promise,
    release: async () => {
      released.resolve();
    }
  };
}

/**
 * Answers a record file by its hash: a figure's JSON, or its image as SVG, as a host serves them.
 * @sideEffect Fulfills the route.
 */
async function serveRecordFile(route: Route): Promise<void> {
  const name = new URL(route.request().url()).pathname.slice(RECORD_FILES_PATH.length);
  const isImage = name.endsWith('.svg');
  const file = recordFiles.get(isImage ? name.slice(0, -'.svg'.length) : name);
  if (file === undefined) {
    await route.fulfill({status: 404});
    return;
  }
  if (!isImage) {
    await route.fulfill({contentType: 'application/json', body: file});
    return;
  }
  const figure = JSON.parse(file) as {readonly kind: string; readonly markup?: string};
  await route.fulfill({contentType: 'image/svg+xml', body: figure.markup ?? ''});
}

/** Every address the page asks for, in order. */
function watchRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', request => urls.push(request.url()));
  return urls;
}

/** @sideEffect Records every layout shift each page of `context` makes, from its first paint. */
async function watchShifts(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const shifts: {value: number; hadRecentInput: boolean; sources: string[]}[] = [];
    (window as IslandWindow).islandShifts = shifts;
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
          sources: {node: Node | null}[];
        };
        shifts.push({
          value: shift.value,
          hadRecentInput: shift.hadRecentInput,
          sources: shift.sources.map(({node}) =>
            node instanceof Element ? node.outerHTML.slice(0, 200) : String(node?.textContent)
          )
        });
      }
    }).observe({type: 'layout-shift', buffered: true});
  });
}

/**
 * Keeps the island's elements under `name`, and each cell's box: as painted, and once live and run.
 * @sideEffect Stores them in the page.
 */
async function noteIslandNodes(page: Page, name: 'painted' | 'live'): Promise<void> {
  await page.evaluate(kept => {
    const island = document.querySelector('[data-reader-island]');
    if (island === null) {
      throw new Error('The page has no reader island.');
    }
    const islandWindow = window as IslandWindow;
    islandWindow.islandNodes = {...islandWindow.islandNodes, [kept]: [...island.querySelectorAll('*')]};
    islandWindow.islandBoxes = [...island.querySelectorAll('[aria-label^="Cell "]')].map(cell => {
      const {x, y, width, height} = cell.getBoundingClientRect();
      return {x, y, width, height};
    });
  }, name);
}

/** Every element kept under `name` is still the island's, and every cell's box is where it was. */
async function expectSameNodes(page: Page, name: 'painted' | 'live'): Promise<void> {
  const reading = await page.evaluate(kept => {
    const islandWindow = window as IslandWindow;
    const island = document.querySelector('[data-reader-island]');
    const nodes = islandWindow.islandNodes?.[kept] ?? [];
    return {
      kept: nodes.length,
      lost: nodes
        .filter(node => !node.isConnected || island?.contains(node) !== true)
        .map(node => node.outerHTML.slice(0, 300)),
      boxes: [...(island?.querySelectorAll('[aria-label^="Cell "]') ?? [])].map(cell => {
        const {x, y, width, height} = cell.getBoundingClientRect();
        return {x, y, width, height};
      }),
      noted: islandWindow.islandBoxes
    };
  }, name);
  expect(reading.kept).toBeGreaterThan(0);
  expect(reading.lost).toEqual([]);
  expect(reading.boxes).toEqual(reading.noted);
}

/** No layout shift since the page's first paint. */
async function expectNoShift(page: Page): Promise<void> {
  const shifts = await page.evaluate(() => (window as IslandWindow).islandShifts ?? []);
  await test.info().attach('island-shifts', {body: JSON.stringify(shifts), contentType: 'application/json'});
  const total = shifts.reduce((sum, shift) => sum + shift.value, 0);
  console.info('island layout shift', test.info().title, total);
  expect(total).toBeLessThanOrEqual(MAX_LAYOUT_SHIFT);
  expect(shifts).toEqual([]);
}

/** Waits for the island's own React root to have taken over its controls. */
async function waitForLiveIsland(page: Page): Promise<void> {
  await expect.poll(() => checkIsIslandLive(page), {timeout: test.info().timeout}).toBe(true);
}

async function readHostRenders(page: Page): Promise<number> {
  return page.evaluate(() => (window as IslandWindow).hostPage?.renders ?? 0);
}

/**
 * Opens the island with its code held back, after its first paint, ready for a person's input.
 * @sideEffect Routes the island's code and watches for layout shifts.
 */
async function openHeldIsland(page: Page): Promise<HeldCode> {
  await watchShifts(page.context());
  const code = await holdIslandCode(page);
  await openIsland(page);
  await expect(page.getByRole('heading', {name: 'Brewing', exact: true})).toBeVisible();
  await expect.poll(() => readHostRenders(page)).toBeGreaterThan(0);
  return code;
}

/** @sideEffect Lets the island's held code load, and waits for the island to be live. */
async function goLive(page: Page, code: HeldCode): Promise<void> {
  await code.requested;
  await expect.poll(() => checkIsIslandLive(page)).toBe(false);
  await code.release();
  await waitForLiveIsland(page);
}

async function checkIsIslandLive(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const control = document.querySelector('[data-reader-island] input');
    return control !== null && Object.keys(control).some(key => key.startsWith('__reactProps'));
  });
}

async function readBox(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('The control has no box on the page.');
  }
  return box;
}

/**
 * Samples each control's value every frame from now on, a box's checked state for a switch or pill, so
 * a value that ever went back to what it was shows up.
 * @sideEffect Starts a sampler in the page.
 */
async function watchValues(page: Page, controls: readonly Locator[]): Promise<void> {
  const handles = await Promise.all(controls.map(control => control.elementHandle()));
  await page.evaluate(elements => {
    const samples: string[] = [];
    (window as IslandWindow).islandValues = samples;
    const sample = (): void => {
      for (const element of elements) {
        if (
          element instanceof HTMLInputElement &&
          (element.type === 'checkbox' || element.type === 'radio')
        ) {
          samples.push(String(element.checked));
        } else if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement) {
          samples.push(element.value);
        }
      }
      requestAnimationFrame(sample);
    };
    sample();
  }, handles);
}

/** No sampled value went back to one of `before`, and the page never shifted. */
async function expectNoSnapBack(page: Page, before: readonly string[]): Promise<void> {
  const {values, shifts} = await page.evaluate(() => ({
    values: (window as IslandWindow).islandValues ?? [],
    shifts: (window as IslandWindow).islandShifts ?? []
  }));
  expect(values.length).toBeGreaterThan(0);
  expect(values.filter(value => before.includes(value))).toEqual([]);
  expect(shifts.filter(shift => !shift.hadRecentInput)).toEqual([]);
}

/** The prose that reads every control says `summary`, once the notebook has run with them. */
async function expectSummary(page: Page, summary: string): Promise<void> {
  await expect(page.getByText(`Brew: ${summary}.`, {exact: true})).toBeVisible();
}

function laterOutput(page: Page): Locator {
  return page.getByRole('region', {name: 'Output of cell later', exact: true});
}

/** The result below the fold, not yet reached, says the inputs it was made with have changed. */
async function expectFlagged(page: Page): Promise<void> {
  await expect(laterOutput(page)).toHaveAccessibleDescription(
    'Input cell controls changed since this output was made.'
  );
}

/**
 * Loads the island with its code held, checks the page loaded none of the reader meanwhile, lets it go
 * live and run, and checks it kept every node and box it painted while its host kept rendering.
 * @sideEffect Opens the island on `page`.
 */
async function expectStableIslandLoad(page: Page): Promise<void> {
  const requests = watchRequests(page);
  const code = await holdIslandCode(page);
  const sandbox = await holdSandbox(page);
  await openIsland(page);
  await expect.poll(() => readHostRenders(page)).toBeGreaterThan(2);
  await noteIslandNodes(page, 'painted');
  await code.requested;
  expect(requests.filter(url => READER_MODULES.test(url))).toEqual([]);

  await code.release();
  await waitForLiveIsland(page);
  await expectSameNodes(page, 'painted');
  await page.getByRole('slider', {name: 'Strength', exact: true}).focus();
  await sandbox.requested;
  await sandbox.release();
  await waitForRuntimeIdle(page);
  await expect(page.getByText(RECORDED_SUMMARY, {exact: true})).toBeVisible();
  // The chart can start beyond lazy admission on a phone. Reach it without changing its recorded box.
  const chart = page.getByRole('listitem', {name: 'Cell strengths', exact: true});
  const recordedBox = await chart.boundingBox();
  await chart.scrollIntoViewIfNeeded();
  await expect(page.locator('[data-reader-island] img[data-recorded-figure]')).toHaveCount(0, {
    timeout: test.info().timeout
  });
  await expect(chart.locator('[data-display-cell="strengths"]')).toHaveAttribute(
    'data-display-state',
    'ready',
    {timeout: test.info().timeout}
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  expect(await chart.boundingBox()).toEqual(recordedBox);
  await noteIslandNodes(page, 'live');
  const renders = await readHostRenders(page);
  await page.getByRole('button', {name: 'Unrelated', exact: true}).click();
  await expect.poll(() => readHostRenders(page)).toBeGreaterThan(renders + 10);

  await expectSameNodes(page, 'live');
  await expectNoShift(page);
  await expect(page.getByRole('slider', {name: 'Strength', exact: true})).toHaveValue('10');
  await expect(page.getByRole('switch', {name: 'Iced', exact: true})).not.toBeChecked();
}

/**
 * Focuses the slider far below the fold without scrolling to it, as a keyboard or assistive reader can,
 * and moves it one step.
 * @sideEffect Moves the slider.
 */
async function moveDoseUnseen(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.addEventListener('message', event => {
      const heard = (event.data as {event?: {type?: string; name?: string}} | undefined)?.event;
      if (heard?.type === 'cell-started' && heard.name === 'dose') {
        document.documentElement.dataset.doseStarted = '';
      }
    });
  });
  const dose = page.getByRole('slider', {name: 'Dose', exact: true});
  await dose.evaluate(input => (input as HTMLInputElement).focus({preventScroll: true}));
  await page.keyboard.press('ArrowRight');
  await expect(dose).toHaveValue('28');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

/** The moved slider and its dependent prose run together without scrolling to either cell. */
async function expectDoseRan(page: Page): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('data-dose-started');
  await expect(page.getByRole('slider', {name: 'Dose', exact: true})).toHaveValue('28');
  const output = page.getByRole('region', {name: 'Output of cell dosed', exact: true});
  await expect(output).toHaveText('Dose now 28.');
  await expect(output).toHaveAccessibleDescription('');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

/**
 * Every console error and warning the page logs, such as a hydration mismatch, and every page error.
 * The dev server's live reload can't reach a page the test serves itself, which isn't the island's.
 */
function watchConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', message => {
    if (
      (message.type() === 'error' || message.type() === 'warning') &&
      !DEV_SERVER_NOISE.test(message.text())
    ) {
      errors.push(message.text());
    }
  });
  page.on('pageerror', error => errors.push(error.message));
  return errors;
}

/** How many moves a drag takes between its ends, enough for a browser to follow it. */
const DRAG_STEPS = 4;

/**
 * The project's own pointer, held down across steps: a finger on a touch screen, through the DevTools
 * protocol's touch events, and a mouse elsewhere.
 */
async function holdPointer(page: Page): Promise<{
  readonly down: (x: number, y: number) => Promise<void>;
  readonly move: (x: number, y: number) => Promise<void>;
  readonly up: () => Promise<void>;
}> {
  if (test.info().project.use.hasTouch !== true) {
    return {
      down: async (x, y) => {
        await page.mouse.move(x, y);
        await page.mouse.down();
      },
      move: (x, y) => page.mouse.move(x, y, {steps: DRAG_STEPS}),
      up: () => page.mouse.up()
    };
  }
  const session = await page.context().newCDPSession(page);
  const at = {x: 0, y: 0};
  const touch = async (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    x: number,
    y: number
  ): Promise<void> => {
    await session.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x, y}]});
    at.x = x;
    at.y = y;
  };
  return {
    down: (x, y) => touch('touchStart', x, y),
    move: async (x, y) => {
      const from = {...at};
      for (let step = 1; step <= DRAG_STEPS; step++) {
        await touch(
          'touchMove',
          from.x + ((x - from.x) * step) / DRAG_STEPS,
          from.y + ((y - from.y) * step) / DRAG_STEPS
        );
      }
    },
    up: () => touch('touchEnd', at.x, at.y)
  };
}

/**
 * Presses a control as the project's pointer does: a tap on a touch screen, where a label's reach past
 * its face takes the finger, and a click elsewhere.
 * @sideEffect Presses `target`.
 */
async function press(target: Locator): Promise<void> {
  if (test.info().project.use.hasTouch === true) {
    await target.tap();
    return;
  }
  await target.click();
}

/** @sideEffect Presses the label that names `name`, which a switch or a pill is, as a person does. */
async function pressLabel(page: Page, name: string): Promise<void> {
  await press(page.locator('[data-reader-island] label').filter({hasText: new RegExp(`^${name}$`)}));
}
