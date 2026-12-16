import {createServer} from 'node:http';

import type {Locator, Page} from '@playwright/test';

import {
  choosePreview,
  gotoHydrated,
  openNotebookText,
  openSidebar,
  waitForHydration,
  waitForRuntimeIdle
} from './page.fixture.ts';
import {expect, test as base} from './test.fixture.ts';

/*
 * Types.
 */

type Box = {x: number; y: number; width: number; height: number};
type CodeGeometry = readonly {
  readonly top: number;
  readonly height: number;
  readonly width: number;
  readonly lineTops: readonly number[];
}[];
type Shift = {
  value: number;
  recentInput: boolean;
  time: number;
  sources: {markup: string; before: Box; after: Box}[];
};
type Measurement = {
  first?: Box[];
  last?: Box[];
  changes: {selector: string; before: Box; after: Box}[];
  shifts: Shift[];
  supportsShifts: boolean;
  hasAnchors: boolean;
  hasOrphanChevron: boolean;
  stop: () => void;
};
type LayoutWindow = Window & {layoutMeasurement?: Measurement};

type SwitchWindow = Window & {
  notebookSwitch?: {paints: string[]; isStopped: boolean; release: () => void};
};

type SwitchFrame = {
  readonly hasCheckLine: boolean;
  readonly hasReader: boolean;
  readonly titleLeft: number;
  readonly titleTop: number;
  readonly proseTop: number;
};

type ModeSwitchWindow = Window & {modeSwitch?: {frames: SwitchFrame[]; stop: () => void}};

type ArticleWindow = Window & {articlePaints?: {count: number; isStopped: boolean}};

type GridPaintWindow = Window & {
  gridPaints?: {placeholder: string | undefined; isPending: boolean; isInert: boolean}[];
};

type NewNotebookWindow = Window & {
  newNotebookPaint?: {hasPending: boolean; release: () => void};
};

type ChartPaintWindow = Window & {
  chartPaints?: Record<string, Record<number, Pick<Box, 'width' | 'height'>>>;
};

type ChartBoxSpec = {readonly cell: string; readonly selector: string};

/*
 * Constants.
 */

const TITLE = 'Phyllotaxis, or why sunflower seeds spiral by the golden angle, seed after seed';
const RESTORED_EDIT_AGE_MS = 2 * 60_000;
const RESTORED_TITLE = 'An edited notebook restored after refresh';
const RESTORED_SUMMARY =
  'A description that wraps on a phone, kept through a saved or unsaved notebook refresh.';
const KEPT_DRAFTS_KEY = 'typerion:drafts';
const MAX_PENDING_SWAP_DRIFT_PX = 1;
/** Frames sampled after a mode switch's destination shows, long enough to catch a late move. */
const SETTLED_SWITCH_FRAMES = 20;
const ANCHOR_PROSE = 'This paragraph anchors the notebook below its first editor.';
const MAX_HEADER_CENTER_DRIFT_PX = 0.75;
const MAX_WORDMARK_WIDTH_DRIFT_PX = 0.1;
const MAX_CODE_LINE_WIDTH_DRIFT_PX = 0.5;
const CHART_CELLS = [
  'vega',
  'altair',
  'matplotlib',
  'base',
  'lattice',
  'ggplot',
  'kinds',
  'series-vega',
  'series-matplotlib',
  'series-plotly',
  'series-ggplot',
  'rain',
  'months',
  'warm',
  'scatter',
  'interactive',
  'zoom-matplotlib',
  'lasso',
  'scatter-3d',
  'ggplotly'
] as const;
const CHART_BOXES: readonly ChartBoxSpec[] = [
  ...CHART_CELLS.map(cell => ({cell, selector: `figure[data-display-cell="${cell}"]`})),
  {cell: 'scene', selector: 'figure[data-view-cell="scene"] > [data-output-card]'}
];
const CHART_DRAW_MS = 120_000;
const CHART_COPY_MS = 180_000;
const NOTEBOOK = `---
typerion: 1
title: "${TITLE}"
summary: ""
---

\`\`\`ts {#first read=code}
const answer = 42;
void answer;
\`\`\`

<!-- cell after -->
## After the editor

This paragraph anchors the notebook below its first editor.
`;
const FONT_NOTEBOOK = NOTEBOOK.replace(
  'const answer = 42;',
  'const answer = {customer_id: 123, total: 42, currency: "USD", description: "A long checkout line with 0O and 1lI"};'
);
const FRAME_NOTEBOOK = `---
typerion: 1
title: A remembered view
summary: ""
---

\`\`\`ts {#drawing}
import {view} from 'typerion:view';
view.querySelector('div')!.textContent = 'A drawing';
\`\`\`

\`\`\`html {for=drawing}
<div style="height: 120px"></div>
\`\`\`

<!-- cell after -->
After the drawing.
`;
const LONG_NOTEBOOK = `---
typerion: 1
title: A long notebook
summary: A reload remembers the cell, not the document's old height.
---

${Array.from(
  {length: 48},
  (_, index) => `<!-- cell section-${index} -->
## Section ${index}

This section has its own place in a long notebook.

A reload keeps the same logical cell even before the editors finish mounting.
`
).join('\n')}`;
const OPENING_ANCHORS = ['[data-page-bar]', 'main h1', '#cell-first', '#cell-after'];
const FRAME_ANCHORS = ['iframe[title="View of cell drawing"]', '#cell-after'];
const DEEP_CELL = '#cell-section-32';
const VISIBLE_OFFSET = -40;

const READING_NOTEBOOK = `---
typerion: 1
title: Monthly savings
summary: Change a monthly contribution to see a year of savings.
---

<!-- cell intro -->

Choose a monthly contribution.

\`\`\`ts {#contribution}
import {slider} from 'typerion:input';
export const monthly = slider({label: 'Monthly contribution', min: 0, max: 1000, value: 100, step: 10});
\`\`\`

\`\`\`ts {#projection}
import {monthly} from 'cell:contribution';
import {table} from 'typerion:view';
table([3, 6, 12].map(months => ({months, saved: months * monthly.get()})));
\`\`\`
`;

const EMPTY_TEXT_NOTEBOOK = `---
typerion: 1
title: Text cell layout
summary: Empty text remains still.
---

<!-- cell intro -->
## MD intro

<!-- cell empty -->

<!-- cell after -->
After the empty editor.
`;

/*
 * Tests.
 */

const test = base.extend<{pageConsole: void}>({
  pageConsole: [
    async ({page}, use) => {
      const errors = new Set<string>();
      page.on('pageerror', error => errors.add(error.message));
      page.on('console', message => {
        if (message.type() === 'error') {
          errors.add(message.text());
        }
      });
      await use();
      expect([...errors]).toEqual([]);
    },
    {auto: true}
  ]
});

// Each test opens its own page and shares no state, so a CI shard can take any of them.
test.describe.configure({mode: 'parallel'});

for (const mode of ['edit', 'read'] as const) {
  for (const width of [1440, 390, 320]) {
    for (const scale of ['100%', '200%']) {
      test(`code font keeps ${mode} line boxes at ${width}px and ${scale} text`, async ({page}) => {
        await page.setViewportSize({width, height: 1000});
        await page.addInitScript(scale => {
          if (window.top === window) {
            document.addEventListener(
              'DOMContentLoaded',
              () => {
                document.documentElement.style.fontSize = scale;
              },
              {once: true}
            );
          }
        }, scale);
        await openNotebookText(page, 'code-font.typerion.md', FONT_NOTEBOOK);
        await expect(page.locator('#cell-first .cm-content')).toBeVisible();
        await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
        await waitForRuntimeIdle(page);
        const {web, fallback} = await prepareCodeFonts(page);
        if (mode === 'read') {
          await choosePreview(page);
          await expect(page.getByRole('button', {name: 'Run cell first', exact: true})).toHaveCount(0);
          await expect(page.locator('#cell-first .cm-content')).toHaveCount(0);
          await expect(page.locator('#cell-first pre')).toBeVisible();
        }
        await page.locator('html').evaluate((root, family) => {
          root.style.setProperty('--ty-fonts-mono', family);
        }, fallback);
        await settlePaint(page);
        const before = await readCodeGeometry(page);
        await page.locator('html').evaluate((root, family) => {
          root.style.setProperty('--ty-fonts-mono', family);
        }, web);
        await settlePaint(page);
        const after = await readCodeGeometry(page);
        await test.info().attach('code-font-geometry', {
          body: JSON.stringify({before, after}),
          contentType: 'application/json'
        });
        expectCodeGeometry(before, after);
      });
    }
  }
}

test('a new notebook paints its real heading and empty cell without a skeleton', async ({page}) => {
  await gotoHydrated(page, '/');
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    const descriptor = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'get')!;
    const original = descriptor.value as IDBObjectStore['get'];
    const state = {hasPending: false, releases: [] as (() => void)[]};
    Object.assign(window, {newNotebookPaint: state});
    IDBObjectStore.prototype.get = function (key) {
      const request = original.call(this, key);
      if (this.name === 'drafts' && this.transaction.mode === 'readonly') {
        request.addEventListener(
          'success',
          event => {
            event.stopImmediatePropagation();
            state.releases = [...state.releases, () => request.dispatchEvent(new Event('success'))];
          },
          {capture: true, once: true}
        );
      }
      return request;
    };
    const observer = new MutationObserver(() => {
      state.hasPending ||= document.querySelector('[data-pending-cells]') !== null;
    });
    observer.observe(document.body, {childList: true, subtree: true});
    Object.assign(state, {
      release: () => {
        observer.disconnect();
        IDBObjectStore.prototype.get = original;
        for (const release of state.releases) {
          release();
        }
      }
    });
  });
  try {
    await page.evaluate(startMeasurement, {
      selectors: ['textarea[aria-label="Title"]', 'textarea[aria-label="Description"]', '#cell-cell-1']
    });
    await page.getByRole('main').getByRole('button', {name: 'New notebook', exact: true}).click();
    const source = page.getByRole('textbox', {name: 'Source of cell cell-1', exact: true});
    await expect(source).toBeVisible();
    await expect(source).toBeFocused();
    await expect(source).toHaveAccessibleName('Source of cell cell-1');
    await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue('');
    await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
    await waitForRuntimeIdle(page);
    await settlePaint(page);
    await expectStable(page);
    expect(await page.evaluate(() => (window as NewNotebookWindow).newNotebookPaint!.hasPending)).toBe(false);
    await captureNotebookPaint(page, 'new-notebook');
  } catch (error) {
    await captureNotebookPaint(page, 'new-notebook-failed');
    throw error;
  } finally {
    await page.evaluate(() => (window as NewNotebookWindow).newNotebookPaint!.release());
  }
});

test('the notebook listing keeps its heading and first card row still from first paint', async ({
  page,
  baseURL,
  listingDelivery
}) => {
  // Optional fonts can rewrap offscreen summaries without moving the visible first row.
  await page.addInitScript(startMeasurement, {
    selectors: ['main h1', 'main .ty-card-grid > li:first-child']
  });
  const stream = listingDelivery === 'held' ? await holdListingStream(page, baseURL!) : undefined;
  try {
    if (stream === undefined) {
      await gotoHydrated(page, '/');
    } else {
      await page.goto(stream.url, {waitUntil: 'commit'});
      await page.locator('main .ty-card-grid > li:nth-child(4)').waitFor();
      await settlePaint(page);
      stream.release();
      await waitForHydration(page);
    }
    await page.evaluate(() => document.fonts.ready);
    await page
      .locator('main .ty-card-grid > li')
      .first()
      .locator('img:visible')
      .evaluateAll(images => Promise.all(images.map(image => (image as HTMLImageElement).decode())));
    const heading = await page.locator('main h1').boundingBox();
    const grid = await page.locator('main .ty-card-grid').first().boundingBox();
    expect(heading!.x).toBe(grid!.x);
    await settlePaint(page);
    await expectStable(page);
  } finally {
    await stream?.close();
  }
});

for (const choice of ['open', 'closed'] as const) {
  test(`the ${choice} sidebar keeps its real toggle and brand still from first paint`, async ({
    page,
    isMobile
  }) => {
    await page.addInitScript(choice => localStorage.setItem('typerion:sidebar', choice), choice);
    const toggleSelector =
      choice === 'open' && !isMobile
        ? '#notebooks-sidebar [data-sidebar-toggle]'
        : '[data-page-bar] [data-sidebar-toggle]';
    const selectors =
      choice === 'open' && !isMobile
        ? [toggleSelector, '#notebooks-sidebar a[aria-label="Typerion"]']
        : [toggleSelector];
    await page.addInitScript(startMeasurement, {
      selectors,
      shiftScope: '#notebooks-sidebar, [data-page-bar]'
    });
    const code = Promise.withResolvers<void>();
    const displayFont = Promise.withResolvers<void>();
    const fontRequest = Promise.withResolvers<string>();
    await page.route('**/*', async route => {
      const request = route.request();
      if (request.resourceType() !== 'script' && request.url().includes('michroma-latin-400')) {
        fontRequest.resolve(request.url());
        await displayFont.promise;
      }
      if (request.resourceType() === 'script') {
        await code.promise;
      }
      await route.fallback();
    });
    try {
      await page.goto('/', {waitUntil: 'commit'});
      const toggle = page.locator(toggleSelector);
      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute('aria-expanded', String(choice === 'open' && !isMobile));
      await expect(toggle).not.toHaveAttribute('aria-pressed');
      await page.waitForFunction(() => [...document.fonts].some(face => face.family === 'Michroma'));
      const fontUrl = await fontRequest.promise;
      await settlePaint(page);
      code.resolve();
      await waitForHydration(page);
      displayFont.resolve();
      await page.evaluate(() => document.fonts.ready);
      if (choice === 'open' && !isMobile) {
        const wordmark = page.locator('#notebooks-sidebar .ty-wordmark__text');
        const widthDifference = await wordmark.evaluate(async (element, url) => {
          // A fresh family exercises reselection after optional loading kept the fallback.
          const face = new FontFace('Michroma reselected', `url('${url}')`, {display: 'swap'});
          document.fonts.add(await face.load());
          element.style.fontFamily = "'Michroma reselected'";
          const text = document.createRange();
          text.selectNodeContents(element);
          return Math.abs(element.getBoundingClientRect().width - text.getBoundingClientRect().width);
        }, fontUrl);
        expect(widthDifference).toBeLessThanOrEqual(MAX_WORDMARK_WIDTH_DRIFT_PX);
      }
      await settlePaint(page);
      await expectStable(page);
    } finally {
      code.resolve();
      displayFont.resolve();
    }
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the ${colorScheme} header keeps one center line with the sidebar open and closed`, async ({
    page,
    isMobile
  }) => {
    await page.emulateMedia({colorScheme});
    await openNotebookText(page, 'sidebar-layout.typerion.md', FRAME_NOTEBOOK);
    await expect(page.locator('[data-draft-title] button')).toBeEnabled();
    await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    const sidebar = await openSidebar(page);
    const close = sidebar.getByRole('button', {name: 'Hide sidebar', exact: true});
    const openBox = await close.boundingBox();
    const actionIcon = sidebar.getByRole('button', {name: 'New notebook', exact: true}).locator('svg');
    const iconBox = (await actionIcon.boundingBox())!;
    expect(openBox!.x + openBox!.width / 2).toBeCloseTo(iconBox.x + iconBox.width / 2, 1);
    await expectHeaderCenters(page, sidebar);
    const bar = page.locator('[data-page-bar]');
    const title = bar.locator('[data-draft-title] button');
    const status = bar.locator('[data-save-state]');
    const controls = isMobile ? bar.getByRole('button', {name: 'More actions'}) : bar.getByRole('radiogroup');
    // A phone hides the settled status by design, so it has no box to hold still.
    const tracked = isMobile ? [title, controls] : [title, status, controls];
    const before = await Promise.all(tracked.map(locator => locator.boundingBox()));
    const sidebarWidth = (await sidebar.boundingBox())!.width;
    await page.mouse.move(0, 200);
    const openTint = await close.evaluate(element => getComputedStyle(element).backgroundImage);
    await close.click();
    const opener = bar.getByRole('button', {name: 'Show sidebar', exact: true});
    await expect(opener).toBeVisible();
    expect(await opener.boundingBox()).toEqual(openBox);
    await expect(opener).toHaveAttribute('aria-expanded', 'false');
    await expect(opener).not.toHaveAttribute('aria-pressed');
    await page.mouse.move(0, 200);
    expect(await opener.evaluate(element => getComputedStyle(element).backgroundImage)).toBe(openTint);
    const after = await Promise.all(tracked.map(locator => locator.boundingBox()));
    for (const [index, box] of after.entries()) {
      expect(box!.y).toBe(before[index]!.y);
      expect(Math.abs(box!.x - before[index]!.x)).toBeLessThanOrEqual(isMobile ? 0 : sidebarWidth);
    }
    expect(after.at(-1)).toEqual(before.at(-1));
    await expectHeaderCenters(page);
    expect(after[0]!.x).toBeGreaterThanOrEqual(openBox!.x + openBox!.width);
    const reopened = await openSidebar(page);
    expect(await reopened.getByRole('button', {name: 'Hide sidebar', exact: true}).boundingBox()).toEqual(
      openBox
    );
  });
}

test('Preview starts controls and a small table at the card padding without changing Edit geometry', async ({
  page,
  isMobile
}) => {
  await openNotebookText(page, 'savings.typerion.md', READING_NOTEBOOK);
  const editedTable = page.getByRole('group', {name: 'Table of cell projection', exact: true});
  await expect(editedTable).toBeVisible();
  const editBox = await editedTable.boundingBox();
  await choosePreview(page);
  const article = page.getByRole('list', {name: 'Notebook cells', exact: true});
  const prose = article.locator('[data-cell="intro"] [data-text-prose] p');
  const controls = article.locator('[data-cell="contribution"] [data-cell-controls]');
  const table = editedTable.locator('table').locator('..');
  await expect(prose).toBeVisible();
  // Each cell is a card in the code column, with its sections' content at its padding.
  const edge = (await controls.boundingBox())!.x;
  expect((await table.boundingBox())!.x).toBeCloseTo(edge, 0);
  // A wide card starts left of the prose column. A phone's card shares the prose's edge.
  if (isMobile) {
    expect(edge).toBeCloseTo((await prose.boundingBox())!.x, 0);
  } else {
    expect(edge).toBeLessThan((await prose.boundingBox())!.x);
  }
  await page.evaluate(startMeasurement, {
    selectors: ['#cell-intro', '#cell-contribution', '#cell-projection']
  });
  await page.getByRole('textbox', {name: 'Monthly contribution, typed', exact: true}).fill('110');
  await page.getByRole('textbox', {name: 'Monthly contribution, typed', exact: true}).press('Enter');
  await expect(editedTable.getByRole('cell', {name: '1320', exact: true})).toBeVisible();
  await settlePaint(page);
  await expectStable(page);
  await page.reload();
  await waitForHydration(page);
  await expect(page.getByRole('article', {name: 'Cell projection', exact: true})).toBeVisible();
  expect((await editedTable.boundingBox())!.x).toBe(editBox!.x);
  expect((await editedTable.boundingBox())!.width).toBe(editBox!.width);
});

test('opening a notebook keeps its first painted anchors still through editor hydration', async ({page}) => {
  await gotoHydrated(page, '/');
  const held = Promise.withResolvers<void>();
  await page.route(/\/cellEditorView(?:\.ts|-[^/]+\.js)(?:\?|$)/, async route => {
    await held.promise;
    await route.fallback();
  });
  await page.addInitScript(startMeasurement, {selectors: OPENING_ANCHORS});
  try {
    await openNotebookText(page, 'layout.typerion.md', NOTEBOOK);
    await expect(page.getByRole('region', {name: 'Source of cell first', exact: true})).toBeVisible();
    await settlePaint(page);
    held.resolve();
    await expect(page.getByRole('textbox', {name: 'Source of cell first', exact: true})).toBeVisible();
    await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
    await expect(page.getByText('No exports.', {exact: true})).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await settlePaint(page);
    await expectStable(page);
    await page.screenshot({path: test.info().outputPath('opened.png'), fullPage: true});
  } finally {
    held.resolve();
  }
});

test('Vim bindings keep opening and reload anchors still while loading', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('typerion:key-bindings', 'vim'));
  await page.addInitScript(startMeasurement, {selectors: OPENING_ANCHORS});
  const load = {held: Promise.withResolvers<void>()};
  await page.route(/\/vimBindings(?:\.ts|-[^/]+\.js)(?:\?|$)/, async route => {
    await load.held.promise;
    await route.fallback();
  });
  try {
    for (const arrival of ['open', 'reload'] as const) {
      if (arrival === 'open') {
        await openNotebookText(page, 'vim-layout.typerion.md', NOTEBOOK);
      } else {
        load.held = Promise.withResolvers<void>();
        await page.reload();
      }
      const editor = page.locator('#cell-first [data-cell-editor]');
      await expect(editor).toHaveAttribute('aria-busy', 'true');
      await expect(page.getByRole('textbox', {name: 'Source of cell first', exact: true})).toBeVisible();
      await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await settlePaint(page);
      load.held.resolve();
      await expect(editor).toHaveAttribute('aria-busy', 'false');
      await settlePaint(page);
      await expectStable(page);
    }
  } finally {
    load.held.resolve();
  }
});
for (const keys of ['standard', 'vim'] as const) {
  test(`an empty text cell keeps its reload height with ${keys} keys`, async ({page}) => {
    await page.addInitScript(keys => localStorage.setItem('typerion:key-bindings', keys), keys);
    await openNotebookText(page, 'empty-text.typerion.md', EMPTY_TEXT_NOTEBOOK);
    await expect(page.locator('#cell-empty .cm-content')).toBeVisible();
    await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
    // Saved does not mean the checker worker's imports have finished.
    await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
    const held = Promise.withResolvers<void>();
    await page.route(/\/cellEditorView(?:\.ts|-[^/]+\.js)(?:\?|$)/, async route => {
      await held.promise;
      await route.fallback();
    });
    await page.addInitScript(startMeasurement, {
      selectors: ['#cell-empty', '#cell-after'],
      shiftScope: '#cell-empty, #cell-after'
    });
    try {
      await page.reload();
      await expect(page.locator('#cell-empty [data-editor-stand-in]')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await settlePaint(page);
      held.resolve();
      await expect(page.locator('#cell-empty .cm-content')).toBeVisible();
      await expect(page.locator('#cell-empty [data-cell-editor]')).toHaveAttribute('aria-busy', 'false');
      await settlePaint(page);
      await expectStable(page);
    } finally {
      held.resolve();
    }
  });

  test(`an empty text cell stays still through focus, typing and blur with ${keys} keys`, async ({page}) => {
    await page.addInitScript(keys => localStorage.setItem('typerion:key-bindings', keys), keys);
    await openNotebookText(page, 'empty-text.typerion.md', EMPTY_TEXT_NOTEBOOK);
    const editor = page.locator('#cell-empty .cm-content');
    await expect(editor).toBeVisible();
    await expect(page.locator('#cell-empty [data-cell-editor]')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#cell-empty [data-text-prose]')).not.toHaveAttribute('aria-busy');
    await page.evaluate(() => document.fonts.ready);
    await settlePaint(page);
    await page.evaluate(startMeasurement, {
      selectors: ['#cell-empty', '#cell-after'],
      shiftScope: '#cell-after'
    });
    await editor.click();
    await expect(editor).toHaveAccessibleDescription(/Tab indents.*Escape, then Tab/);
    if (keys === 'vim') {
      await page.keyboard.press('i');
    }
    await page.keyboard.type('Hello');
    await expect(page.locator('#cell-empty [data-text-prose]')).toHaveText('Hello');
    await page.getByRole('textbox', {name: 'Title', exact: true}).click();
    await settlePaint(page);
    await expectStable(page);
    await editor.click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Another line');
    await expect(editor.locator('.cm-line')).toHaveCount(2);
    await expect(page.locator('#cell-empty [data-text-prose]')).toContainText('Another line');
  });
}

for (const persistence of ['saved', 'journal'] as const) {
  test(`a ${persistence} draft reload keeps its known heading and header controls through prose preparation`, async ({
    page
  }) => {
    await openNotebookText(page, 'restored.typerion.md', NOTEBOOK);
    const editor = page.getByRole('textbox', {name: 'Source of cell first', exact: true});
    await expect(editor).toBeVisible();
    await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
    if (persistence === 'journal') {
      await page.evaluate(() => {
        IDBObjectStore.prototype.put = () => {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        };
      });
    }
    await editor.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText('const answer = 43;\nvoid answer;');
    await expect(editor).toHaveText(/^const answer = 43;\s*void answer;$/);
    await page.getByRole('textbox', {name: 'Title', exact: true}).fill(RESTORED_TITLE);
    await page.getByRole('textbox', {name: 'Description', exact: true}).fill(RESTORED_SUMMARY);
    await editor.click();
    if (persistence === 'saved') {
      await expect
        .poll(() =>
          page.evaluate(
            ({storageKey, title}) =>
              localStorage.getItem(storageKey)?.includes(JSON.stringify(title)) ?? false,
            {storageKey: KEPT_DRAFTS_KEY, title: RESTORED_TITLE}
          )
        )
        .toBe(true);
      await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
      await page.clock.setFixedTime(new Date(Date.now() + RESTORED_EDIT_AGE_MS));
    } else {
      await expect(page.locator('[data-save-state="failed"]')).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
      expect(
        await page.evaluate(() =>
          Object.entries(localStorage).some(
            ([key, value]) => key.startsWith('typerion:draft-journal:') && value.includes('answer = 43')
          )
        )
      ).toBe(true);
    }
    await page.evaluate(() => window.scrollTo({top: 0, behavior: 'instant'}));
    const bar = page.locator('[data-page-bar]');
    const trigger = bar.getByRole('button', {name: RESTORED_TITLE, exact: true});
    const titleWeight = await trigger.evaluate(element => getComputedStyle(element).fontWeight);
    const titleColor = await trigger.evaluate(element => getComputedStyle(element).color);
    await captureNotebookPaint(page, 'before');
    const held = Promise.withResolvers<void>();
    await page.route(/\/textRendering(?:\.ts|-[^/]+\.js)(?:\?|$)/, async route => {
      await held.promise;
      await route.fallback();
    });
    await page.addInitScript(startMeasurement, {
      selectors: [
        '[data-page-bar]',
        'main h1',
        'main h1 + p',
        '[data-draft-title]',
        '[data-page-bar] [role="radiogroup"]',
        '[data-page-bar] > div:last-child'
      ],
      shiftScope: '[data-page-bar], main h1, main h1 + p',
      // Compare the two shells in the same font, not during its optional block period.
      baseline: 'fonts-ready' as const
    });
    try {
      await page.reload();
      await expect(trigger).toBeVisible();
      await expect(trigger).toBeDisabled();
      await expect(trigger).toHaveCSS('font-weight', titleWeight);
      await expect(trigger).toHaveCSS('color', titleColor);
      await expect(trigger).toHaveCSS('opacity', '1');
      await expect(trigger.locator('svg')).toBeVisible();
      const keptCells = page.locator('[data-pending-cells]');
      await expect(keptCells).toContainText('const answer = 43;');
      await expect(keptCells).toContainText('This paragraph anchors the notebook below its first editor.');
      await expect(keptCells).toHaveAttribute('inert');
      await expect(keptCells.locator('..').locator(':scope > div:last-child')).toBeHidden();
      await expect(page.getByRole('heading', {name: RESTORED_TITLE, exact: true})).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await settlePaint(page);
      await captureNotebookPaint(page, 'pending');
      held.resolve();
      await expect(editor).toHaveText(/^const answer = 43;\s*void answer;$/);
      await expect(trigger).toBeEnabled();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await settlePaint(page);
      await expectStable(page, 'pending-swap');
    } finally {
      held.resolve();
    }
  });
}

test('sidebar switches keep cached cells or visible placeholders until the editors paint', async ({page}) => {
  await openNotebookText(page, 'first.typerion.md', NOTEBOOK);
  await expect(page.getByRole('textbox', {name: 'Source of cell first', exact: true})).toBeVisible();
  await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
  const secondTitle = 'Another notebook';
  const choosing = page.waitForEvent('filechooser');
  await (await openSidebar(page)).getByText('Open notebook', {exact: true}).click();
  await (
    await choosing
  ).setFiles({
    name: 'second.typerion.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(NOTEBOOK.replaceAll(TITLE, secondTitle))
  });
  await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue(secondTitle);
  await expect(page.getByRole('textbox', {name: 'Source of cell first', exact: true})).toBeVisible();
  await expect(page.locator('[data-save-state="saved"]')).toBeAttached();

  for (const known of ['cached', 'unknown', 'cached'] as const) {
    const target = known === 'cached' ? TITLE : secondTitle;
    const sidebar = await openSidebar(page);
    if (known === 'unknown') {
      const href = await sidebar.getByRole('link', {name: target, exact: true}).getAttribute('href');
      const notebookId = href!.split('/').at(-2)!;
      await page.evaluate(notebookId => {
        for (const key of Object.keys(sessionStorage)) {
          if (key.startsWith('typerion:draft-heading:') && key.includes(notebookId)) {
            sessionStorage.removeItem(key);
          }
        }
      }, notebookId);
    }
    await page.evaluate(holdNotebookSwitch);
    try {
      await sidebar.getByRole('link', {name: target, exact: true}).click();
      const pending = page.getByRole('region', {name: 'Notebook cells', exact: true});
      await expect(pending).toBeVisible();
      await settlePaint(page);
      const paints = await page.evaluate(() => (window as SwitchWindow).notebookSwitch!.paints);
      expect(paints).toContain(known);
      expect(paints).not.toContain('blank');
      await captureNotebookPaint(page, `switch-${known}`);
    } finally {
      await page.evaluate(() => (window as SwitchWindow).notebookSwitch!.release());
    }
    await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue(target);
    await expect(page.getByRole('textbox', {name: 'Source of cell first', exact: true})).toBeVisible();
    await settlePaint(page);
    const paints = await page.evaluate(() => {
      const state = (window as SwitchWindow).notebookSwitch!;
      state.isStopped = true;
      return state.paints;
    });
    expect(paints).not.toContain('blank');
    expect(paints).toContain('editor');
  }
});

test('a notebook left in Preview reopens through the editor pending form, never the article', async ({
  page
}) => {
  await openNotebookText(page, 'first.typerion.md', NOTEBOOK);
  const source = page.getByRole('textbox', {name: 'Source of cell first', exact: true});
  await expect(source).toBeVisible();
  await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
  await choosePreview(page);
  const choosing = page.waitForEvent('filechooser');
  await (await openSidebar(page)).getByText('Open notebook', {exact: true}).click();
  await (
    await choosing
  ).setFiles({
    name: 'second.typerion.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(NOTEBOOK.replaceAll(TITLE, 'Another notebook'))
  });
  await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue('Another notebook');
  await expect(source).toBeVisible();
  await expect(page.locator('[data-save-state="saved"]')).toBeAttached();

  const sidebar = await openSidebar(page);
  await page.evaluate(holdNotebookSwitch);
  await page.evaluate(watchForArticle);
  let pendingBox: Box | null = null;
  try {
    await sidebar.getByRole('link', {name: TITLE, exact: true}).click();
    const pending = page.locator('[data-pending-cells]');
    await expect(pending.locator('[data-check-status-row]')).toHaveCount(1);
    await expect(page.getByRole('radio', {name: 'Edit', exact: true, includeHidden: true})).toBeChecked();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await settlePaint(page);
    pendingBox = await pending.locator('li[data-cell="first"]').boundingBox();
  } finally {
    await page.evaluate(() => (window as SwitchWindow).notebookSwitch!.release());
  }
  await expect(source).toBeVisible();
  await expect(page.getByRole('radio', {name: 'Edit', exact: true, includeHidden: true})).toBeChecked();
  await settlePaint(page);
  const articlePaints = await page.evaluate(() => {
    const state = (window as ArticleWindow).articlePaints!;
    state.isStopped = true;
    return state.count;
  });
  expect(articlePaints).toBe(0);
  const liveBox = await page.locator('[data-draft-cells] li[data-cell="first"]').boundingBox();
  expectPendingBox(pendingBox!, liveBox!);
});

test('Edit and Preview swap the heading, check line and cells in one frame, both ways', async ({
  page,
  isMobile
}) => {
  await openNotebookText(
    page,
    'layout.typerion.md',
    NOTEBOOK.replace('summary: ""', `summary: "${RESTORED_SUMMARY}"`)
  );
  await expect(page.getByRole('textbox', {name: 'Source of cell first', exact: true})).toBeVisible();
  await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settlePaint(page);
  const bar = page.locator('[data-page-bar]');
  const controls = isMobile
    ? [bar.getByRole('button', {name: 'More actions', exact: true})]
    : [
        bar.getByRole('radiogroup', {name: 'Mode', exact: true}),
        bar.getByRole('button', {name: /^(Light|Dark) mode$/})
      ];
  const boxes = await Promise.all(controls.map(control => control.boundingBox()));

  await page.evaluate(startSwitchSampling, ANCHOR_PROSE);
  await choosePreview(page);
  await expect(page.getByRole('heading', {level: 1, name: TITLE, exact: true})).toBeVisible();
  const toPreview = await readSwitchFrames(page, 'read');
  expect(await Promise.all(controls.map(control => control.boundingBox()))).toEqual(boxes);

  await page.evaluate(startSwitchSampling, ANCHOR_PROSE);
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.getByRole('textbox', {name: 'Source of cell first', exact: true})).toBeVisible();
  const toEdit = await readSwitchFrames(page, 'edit');
  expect(await Promise.all(controls.map(control => control.boundingBox()))).toEqual(boxes);

  for (const frames of [toPreview, toEdit]) {
    expect(frames.filter(frame => frame.hasCheckLine && frame.hasReader)).toEqual([]);
    // The heading keeps its lines, so only its start moves, and only as the cells change.
    expect(new Set(frames.map(frame => frame.titleTop)).size).toBe(1);
    const swap = frames.findIndex(frame => frame.hasReader !== frames[0]!.hasReader);
    expect(swap).toBeGreaterThan(0);
    for (const field of ['titleLeft', 'proseTop'] as const) {
      const moves = frames.flatMap((frame, index) =>
        index > 0 && Math.abs(frame[field] - frames[index - 1]![field]) > MAX_PENDING_SWAP_DRIFT_PX
          ? [index]
          : []
      );
      expect(
        moves.every(index => index === swap),
        field
      ).toBe(true);
    }
  }
});

test('a restored searchable data grid keeps its final box at every reload paint', async ({page}) => {
  // Keep the snapshot under its presentation budget while retaining enough rows to search.
  const searchableRowCount = 20;
  const rows = Array.from(
    {length: searchableRowCount},
    (_, index) => `2025-01-${String(index + 1).padStart(2, '0')},${index},wet`
  ).join('\n');
  await openNotebookText(
    page,
    'weather-data.typerion.md',
    `---
typerion: 1
title: "Weather data"
---

\`\`\`csv {#days key=day set=kind read=""}
day,high,kind
${rows}
\`\`\`

<!-- cell weekdays-intro -->
## Weather rows

Find a day in the table above.
`
  );
  const grid = page.getByRole('grid', {name: 'Data of cell days', exact: true});
  await expect(grid).toBeVisible();
  await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
  await expect(page.locator('[data-save-state="saved"]')).toBeAttached();
  await waitForRuntimeIdle(page);
  await page.evaluate(() => document.fonts.ready);
  await settlePaint(page);
  const cell = page.locator('[data-cell="days"]');
  const finalBox = await cell.boundingBox();
  const held = Promise.withResolvers<void>();
  await page.route(/\/DataGrid(?:\.tsx|-[^/]+\.js)(?:\?|$)/, async route => {
    await held.promise;
    await route.fallback();
  });
  await page.addInitScript(() => {
    const browser = window as GridPaintWindow;
    browser.gridPaints = [];
    function sample(): void {
      const cell = document.querySelector('[data-cell="days"]');
      if (cell !== null && cell.getBoundingClientRect().height > 0) {
        const input = cell.querySelector<HTMLInputElement>('input[type="search"]');
        browser.gridPaints = [
          ...browser.gridPaints!,
          {
            placeholder: input?.getAttribute('placeholder') ?? undefined,
            isPending: cell.closest('[data-pending-cells]') !== null,
            isInert: input?.closest('[inert]') !== null && input !== null
          }
        ];
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  await page.addInitScript(startMeasurement, {
    selectors: ['[data-cell="days"]', '[data-cell="weekdays-intro"]'],
    shiftScope: '[data-cell="days"], [data-cell="weekdays-intro"]'
  });
  try {
    await page.reload();
    await waitForHydration(page);
    await expect(cell).toBeVisible();
    await settlePaint(page);
    expect(await cell.boundingBox()).toEqual(finalBox);
    await expect(page.locator('[data-grid-stand-in]')).toHaveCount(0);
    const pendingSearch = cell.locator('input[type="search"]');
    await expect(pendingSearch).toHaveAttribute('placeholder', 'Find in table');
    await pendingSearch.evaluate((input: HTMLInputElement) => input.focus());
    await page.keyboard.type('discarded');
    await expect(pendingSearch).toHaveValue('');
    held.resolve();
    await expect(grid).toBeVisible();
    await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
    await waitForRuntimeIdle(page);
    await settlePaint(page);
    await expectStable(page);
    const paints = await page.evaluate(() => (window as GridPaintWindow).gridPaints!);
    expect(paints.some(paint => paint.isPending)).toBe(true);
    expect(paints.every(paint => paint.placeholder === 'Find in table')).toBe(true);
    expect(paints.filter(paint => paint.isPending).every(paint => paint.isInert)).toBe(true);
    await expect(cell.locator('input[type="search"]')).toHaveValue('');
  } finally {
    held.resolve();
  }
});

test('chart figures and the custom 3D view keep their first-painted boxes through copying and reload', async ({
  page,
  isMobile
}) => {
  test.setTimeout(4 * CHART_COPY_MS);
  await page.addInitScript(sampleChartBoxes, CHART_BOXES);
  await gotoHydrated(page, '/examples/charts');
  for (const visit of ['reader-cold', 'reader-warm', 'copy', 'return']) {
    if (visit.startsWith('reader')) {
      await page.locator('[data-cell-controls]').getByRole('checkbox').first().focus();
    }
    for (const cell of CHART_CELLS) {
      const figure = page.locator(`figure[data-display-cell="${cell}"]`);
      await figure.evaluate(element => element.scrollIntoView({block: 'center'}));
      await expect(figure).toHaveAttribute('data-display-state', 'ready', {timeout: CHART_DRAW_MS});
    }
    const scene = page.locator('figure[data-view-cell="scene"]');
    await scene.evaluate(element => element.scrollIntoView({block: 'center'}));
    await expect(scene).toHaveAttribute('data-view-ready', 'true', {timeout: CHART_DRAW_MS});
    await waitForRuntimeIdle(page);
    await settlePaint(page);
    const paints = await page.evaluate(() => (window as ChartPaintWindow).chartPaints!);
    const finalBoxes = await page.evaluate(
      specs =>
        Object.fromEntries(
          specs.map(({cell, selector}) => {
            const {width, height} = document.querySelector(selector)!.getBoundingClientRect();
            return [cell, {width, height}];
          })
        ),
      CHART_BOXES
    );
    await test.info().attach(`chart-boxes-${visit}`, {
      body: JSON.stringify(paints),
      contentType: 'application/json'
    });
    await page
      .locator('figure[data-display-cell="series-plotly"]')
      .evaluate(element => element.scrollIntoView({block: 'center'}));
    await test
      .info()
      .attach(`chart-paint-${visit}`, {body: await page.screenshot(), contentType: 'image/png'});
    expect(Object.keys(paints).toSorted()).toEqual(Object.keys(finalBoxes).toSorted());
    for (const [cell, boxes] of Object.entries(paints)) {
      expect(new Set(Object.values(boxes).map(box => JSON.stringify(box))), `${visit}: ${cell}`).toEqual(
        new Set([JSON.stringify(finalBoxes[cell])])
      );
    }
    if (visit === 'reader-warm') {
      // A phone's page bar folds its actions into one menu.
      if (isMobile) {
        await page.getByRole('button', {name: 'More actions', exact: true}).click();
        await page.getByRole('menuitem', {name: 'Edit a copy', exact: true}).click();
      } else {
        await page.getByRole('button', {name: 'Edit a copy', exact: true}).click();
      }
      await page.waitForURL(url => url.pathname.endsWith('/edit'));
    } else if (visit !== 'return') {
      // A copy can reload before an off-screen chart has ever reported a height.
      await page.evaluate(() => localStorage.removeItem('typerion:frame-heights'));
      await page.reload();
    }
  }
});

test('a returning notebook reserves its first frame height before the sandbox arrives', async ({page}) => {
  await openNotebookText(page, 'drawing.typerion.md', FRAME_NOTEBOOK);
  const frame = page.locator(FRAME_ANCHORS[0]!);
  await expect(frame.contentFrame().getByText('A drawing', {exact: true})).toBeVisible();
  await expect.poll(() => frame.evaluate(element => element.clientHeight)).toBeGreaterThan(120);
  await settlePaint(page);
  const drawn = await frame.boundingBox();
  const held = Promise.withResolvers<void>();
  await page.route('**/view.html*', async route => {
    await held.promise;
    await route.fallback();
  });
  await page.addInitScript(startMeasurement, {selectors: FRAME_ANCHORS});
  try {
    await page.reload();
    await waitForHydration(page);
    await expect(frame).toBeAttached();
    await settlePaint(page);
    const opening = await frame.boundingBox();
    expect(opening?.height).toBe(drawn?.height);
    held.resolve();
    await expect(frame.contentFrame().getByText('A drawing', {exact: true})).toBeVisible();
    await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
    await settlePaint(page);
    await expectStable(page);
  } finally {
    held.resolve();
  }
});

test('a partially visible cell keeps its offset while the long notebook finishes opening', async ({page}) => {
  await openNotebookText(page, 'long-layout.typerion.md', LONG_NOTEBOOK);
  const target = page.locator(DEEP_CELL);
  await expect(target).toContainText('Section 32');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const before = await target.evaluate((cell, offset) => {
    window.scrollTo({top: window.scrollY + cell.getBoundingClientRect().top - offset, behavior: 'instant'});
    return cell.getBoundingClientRect().top;
  }, VISIBLE_OFFSET);
  await page.evaluate(startMeasurement, {selectors: [DEEP_CELL]});
  await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeAttached();
  await settlePaint(page);
  expect(await target.evaluate(cell => cell.getBoundingClientRect().top)).toBe(before);
  await expectStable(page);
});

test('rechecks and returning Edit cells keep the status still', async ({page}) => {
  await openNotebookText(page, 'layout.typerion.md', NOTEBOOK);
  await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settlePaint(page);
  const status = 'main p[role="status"]';
  await page.evaluate(startMeasurement, {
    selectors: [status],
    shiftScope: status
  });
  const editor = page.getByRole('textbox', {name: 'Source of cell first', exact: true});
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('const answer = missing;\nvoid answer;');
  await expect(page.getByRole('status').filter({hasText: /^1 type error$/})).toBeVisible();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('const answer = 43;\nvoid answer;');
  await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
  await settlePaint(page);
  await expectStable(page);
  await choosePreview(page);
  await expect(page.getByRole('group', {name: 'TypeScript source', exact: true})).toHaveAttribute(
    'data-highlight',
    'done'
  );
  await settlePaint(page);
  await expect(page.locator(status)).toHaveCount(0);
  const edit = page.getByRole('radio', {name: 'Edit', exact: true});
  if (await edit.isVisible()) {
    await edit.click();
  } else {
    await page.getByRole('button', {name: 'More actions', exact: true}).click();
    await page.getByRole('menuitemradio', {name: 'Edit', exact: true}).click();
  }
  await expect(page.locator(status)).toContainText('No type errors');
  await page.addInitScript(startMeasurement, {selectors: [status, '#cell-first', '#cell-after']});
  const opening = Promise.withResolvers<void>();
  await page.route(/\/(?:DraftPage|NotebookView)(?:\.tsx|-[\w-]+\.js)(?:\?|$)/, async route => {
    await opening.promise;
    await route.continue();
  });
  try {
    await page.reload({waitUntil: 'commit'});
    // A saved paint keeps the check's words but intentionally has no live role or cell IDs.
    await expect(page.locator('[data-pending-cells]').getByText(/^No type errors$/)).toBeVisible();
    await settlePaint(page);
    opening.resolve();
    await waitForHydration(page);
    await expect(page.locator(status)).toHaveText(/^No type errors$/);
    await settlePaint(page);
    await expectStable(page);
  } finally {
    opening.resolve();
  }
});

/*
 * Helpers.
 */

/** @sideEffect Inserts and removes a baseline probe to measure the wordmark's painted capitals. */
async function expectHeaderCenters(page: Page, sidebar?: Locator): Promise<void> {
  const titleBox = (await page.locator('[data-draft-title] button').boundingBox())!;
  const center = titleBox.y + titleBox.height / 2;
  const controls = page.locator(
    '[data-page-bar] button, [data-page-bar] [role="radiogroup"], [data-page-bar] [data-save-state]'
  );
  for (const control of await controls.all()) {
    if (await control.isVisible()) {
      const box = (await control.boundingBox())!;
      expect(Math.abs(box.y + box.height / 2 - center)).toBeLessThanOrEqual(MAX_HEADER_CENTER_DRIFT_PX);
    }
  }
  if (sidebar === undefined) {
    return;
  }
  for (const element of [
    sidebar.getByRole('button', {name: 'Hide sidebar', exact: true}),
    sidebar.locator('a[aria-label="Typerion"] svg')
  ]) {
    const box = (await element.boundingBox())!;
    expect(Math.abs(box.y + box.height / 2 - center)).toBeLessThanOrEqual(MAX_HEADER_CENTER_DRIFT_PX);
  }
  const capCenter = await sidebar.locator('.ty-wordmark__text').evaluate(element => {
    const context = document.createElement('canvas').getContext('2d')!;
    context.font = getComputedStyle(element).font;
    const metrics = context.measureText(element.textContent.toUpperCase());
    const probe = document.createElement('span');
    probe.style.cssText =
      'display:inline-block;width:0;height:0;padding:0;margin:0;border:0;vertical-align:baseline';
    element.append(probe);
    const baseline = probe.getBoundingClientRect().top;
    probe.remove();
    return baseline - (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
  });
  expect(Math.abs(capCenter - center)).toBeLessThanOrEqual(MAX_HEADER_CENTER_DRIFT_PX);
}

/** @sideEffect Holds real IndexedDB reads and samples every frame of the resulting route transition. */
async function holdNotebookSwitch(): Promise<void> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('typerion');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const transaction = database.transaction('drafts', 'readwrite');
  const state = {
    paints: [] as string[],
    isStopped: false,
    isHeld: true,
    release: () => {
      state.isHeld = false;
    }
  };
  (window as SwitchWindow).notebookSwitch = state;
  transaction.oncomplete = () => database.close();
  const keepBusy = (): void => {
    if (state.isHeld) {
      transaction.objectStore('drafts').get('').onsuccess = keepBusy;
    }
  };
  keepBusy();
  const sample = (): void => {
    const pending = document.querySelector('[data-pending-cells]');
    const readPaint = (): string => {
      if (pending === null) {
        return document.querySelector('[data-draft-cells] [data-cell]') === null ? 'blank' : 'editor';
      }
      if (pending.textContent?.trim() !== '') {
        return 'cached';
      }
      const skeleton = pending.nextElementSibling?.firstElementChild;
      if (skeleton !== undefined && skeleton !== null && getComputedStyle(skeleton).opacity === '1') {
        return 'unknown';
      }
      return 'blank';
    };
    state.paints = [...state.paints, readPaint()];
    if (!state.isStopped) {
      requestAnimationFrame(sample);
    }
  };
  requestAnimationFrame(sample);
}

/** @sideEffect Counts the animation frames that paint Preview's article in the page. */
function watchForArticle(): void {
  const state = {count: 0, isStopped: false};
  (window as ArticleWindow).articlePaints = state;
  const sample = (): void => {
    if (document.querySelector('main [data-reader-id], main [data-reader-section]') !== null) {
      state.count += 1;
    }
    if (!state.isStopped) {
      requestAnimationFrame(sample);
    }
  };
  requestAnimationFrame(sample);
}

/** @sideEffect Captures the known body and its pending replacement in both color schemes. */
async function captureNotebookPaint(page: Page, stage: string): Promise<void> {
  for (const theme of ['light', 'dark']) {
    await page.evaluate(
      theme => document.dispatchEvent(new CustomEvent('typerion:choose-theme', {detail: theme})),
      theme
    );
    await settlePaint(page);
    // Hiding carets writes inline styles to inputs that the pending shell may still be hydrating.
    await page.screenshot({path: test.info().outputPath(`${stage}-${theme}.png`), caret: 'initial'});
  }
  await page.evaluate(() =>
    document.dispatchEvent(new CustomEvent('typerion:choose-theme', {detail: 'light'}))
  );
}

/** @sideEffect Serves the real page with its HTML held between the fourth and fifth visible cards. */
async function holdListingStream(page: Page, origin: string) {
  const html = await (await fetch(origin)).text();
  const gridStart = html.indexOf('<ul class="ty-card-grid"');
  const gridEnd = html.indexOf('</ul>', gridStart);
  const starts = [...html.slice(gridStart, gridEnd).matchAll(/<li\b/g)];
  const fifth = starts[4]?.index;
  if (gridStart < 0 || fifth === undefined) {
    throw new Error('The listing needs at least five cards to split its HTML.');
  }
  const split = gridStart + fifth;
  const htmlGate = Promise.withResolvers<void>();
  const codeGate = Promise.withResolvers<void>();
  await page.route('**/*', async route => {
    if (route.request().resourceType() === 'script') {
      await codeGate.promise;
    }
    await route.continue();
  });
  const server = createServer(async (request, response) => {
    if (request.url === '/') {
      response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
      response.write(html.slice(0, split));
      await htmlGate.promise;
      response.end(html.slice(split));
      return;
    }
    const upstream = await fetch(new URL(request.url!, origin));
    const headers = Object.fromEntries(upstream.headers);
    delete headers['content-encoding'];
    delete headers['content-length'];
    response.writeHead(upstream.status, headers);
    response.end(Buffer.from(await upstream.arrayBuffer()));
  });
  const listening = Promise.withResolvers<void>();
  server.listen(0, '127.0.0.1', listening.resolve);
  await listening.promise;
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The listing stream has no TCP address.');
  }
  const release = () => {
    htmlGate.resolve();
    codeGate.resolve();
  };
  return {
    url: `http://127.0.0.1:${address.port}/`,
    release,
    close: async () => {
      release();
      const closed = Promise.withResolvers<void>();
      server.close(() => closed.resolve());
      server.closeAllConnections();
      await closed.promise;
    }
  };
}

/** @sideEffect Loads the real faces under a fresh family to force reselection after optional loading. */
async function prepareCodeFonts(page: Page) {
  return page.evaluate(async () => {
    const rules = [...document.styleSheets].flatMap(sheet =>
      [...sheet.cssRules].flatMap(rule =>
        'cssRules' in rule ? [...(rule as CSSGroupingRule).cssRules] : [rule]
      )
    );
    const faces = rules.filter(
      (rule): rule is CSSFontFaceRule =>
        rule instanceof CSSFontFaceRule &&
        rule.style.fontFamily.replaceAll(/['"]/g, '') === 'Ioskeley Mono NL'
    );
    if (faces.length !== 2) {
      throw new Error('Code font layout proof needs both declared weights.');
    }
    for (const face of faces) {
      const reselected = new FontFace('Code font reselected', face.style.getPropertyValue('src'), {
        weight: face.style.fontWeight,
        ascentOverride: face.style.getPropertyValue('ascent-override'),
        descentOverride: face.style.getPropertyValue('descent-override'),
        lineGapOverride: face.style.getPropertyValue('line-gap-override')
      });
      document.fonts.add(await reselected.load());
    }
    await document.fonts.ready;
    const stack = getComputedStyle(document.documentElement).getPropertyValue('--ty-fonts-mono');
    const fallback = stack.slice(stack.indexOf(',') + 1);
    await Promise.allSettled([400, 600].map(weight => document.fonts.load(`${weight} 16px ${fallback}`)));
    await document.fonts.ready;
    return {web: `'Code font reselected', ${fallback}`, fallback};
  });
}

/** @sideEffect Reads code line fragments and the following cell's layout anchor. */
async function readCodeGeometry(page: Page): Promise<CodeGeometry> {
  const code = await page.locator('#cell-first .cm-line, #cell-first pre').evaluateAll(elements =>
    elements.map(element => {
      const box = element.getBoundingClientRect();
      const visibleWidth = element.closest('.cm-scroller')?.clientWidth ?? box.width;
      const range = document.createRange();
      // Character ranges survive the highlighter splitting text into spans after the first paint.
      return {
        top: box.top + window.scrollY,
        height: box.height,
        width: Math.min(box.width, visibleWidth),
        lineTops: readTextLineTops(element)
      };

      function readTextLineTops(node: Node): number[] {
        if (node.nodeType !== Node.TEXT_NODE) {
          return [...node.childNodes].flatMap(child => readTextLineTops(child));
        }
        return Array.from({length: node.textContent?.length ?? 0}, (_, index) => {
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          const character = range.getBoundingClientRect();
          return character.top - box.top;
        });
      }
    })
  );
  const anchor = await page.locator('#cell-after').evaluate(element => {
    const box = element.getBoundingClientRect();
    return {
      top: box.top + window.scrollY,
      height: box.height,
      width: box.width,
      lineTops: []
    };
  });
  return [...code, anchor];
}

function expectCodeGeometry(before: CodeGeometry, after: CodeGeometry): void {
  expect(after).toHaveLength(before.length);
  for (const [index, box] of after.entries()) {
    const previous = before[index]!;
    expect(box.height).toBe(previous.height);
    expect(box.top).toBe(previous.top);
    expect(Math.abs(box.width - previous.width)).toBeLessThanOrEqual(MAX_CODE_LINE_WIDTH_DRIFT_PX);
    expect(box.lineTops).toEqual(previous.lineTops);
  }
}

/** @sideEffect Samples each painted anchor and observes shifts, including ones after a press. */
function startMeasurement({
  selectors,
  shiftScope,
  baseline = 'first-frame'
}: {
  selectors: string[];
  shiftScope?: string;
  baseline?: 'first-frame' | 'fonts-ready';
}): void {
  if (window.top !== window) {
    return;
  }
  const browser = window as LayoutWindow;
  browser.layoutMeasurement?.stop();
  const state: Measurement = {
    changes: [],
    shifts: [],
    hasOrphanChevron: false,
    hasAnchors: false,
    supportsShifts: PerformanceObserver.supportedEntryTypes.includes('layout-shift'),
    stop: () => {
      cancelAnimationFrame(pending.frame);
      observer?.disconnect();
    }
  };
  browser.layoutMeasurement = state;
  const pending = {frame: 0};
  const sample = (): void => {
    state.hasOrphanChevron ||= checkHasOrphanChevron();
    const elements = selectors.map(selector => document.querySelector(selector));
    if (elements.every(element => element !== null)) {
      const boxes = elements.map(element => {
        const {x, y, width, height} = element!.getBoundingClientRect();
        return {x, y, width, height};
      });
      state.hasAnchors = true;
      if (!checkCanCaptureBoxes(elements as Element[])) {
        pending.frame = requestAnimationFrame(sample);
        return;
      }
      if (state.first === undefined) {
        state.first = boxes;
      }
      for (const [index, after] of boxes.entries()) {
        const before = state.last?.[index];
        if (before !== undefined && JSON.stringify(before) !== JSON.stringify(after)) {
          state.changes = [...state.changes, {selector: selectors[index]!, before, after}];
        }
      }
      state.last = boxes;
    }
    pending.frame = requestAnimationFrame(sample);
  };
  const observer = state.supportsShifts
    ? new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
            sources: {node: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly}[];
          };
          // Chromium can attribute a shift to text, whose containing element supplies scope and markup.
          const sources = shift.sources.map(({node}) =>
            node instanceof Element ? node : node?.parentElement
          );
          if (
            !state.hasAnchors ||
            (shiftScope !== undefined && !sources.some(source => Boolean(source?.closest(shiftScope))))
          ) {
            continue;
          }
          state.shifts = [
            ...state.shifts,
            {
              value: shift.value,
              recentInput: shift.hadRecentInput,
              time: shift.startTime,
              sources: sources.map((source, index) => ({
                markup: source?.outerHTML.slice(0, 300) ?? '',
                before: shift.sources[index]!.previousRect.toJSON() as Box,
                after: shift.sources[index]!.currentRect.toJSON() as Box
              }))
            }
          ];
        }
      })
    : undefined;
  observer?.observe({type: 'layout-shift'});
  pending.frame = requestAnimationFrame(sample);

  /** A frame the page keeps hidden, such as one painted before its restore script runs, is never seen. */
  function checkCanCaptureBoxes(elements: readonly Element[]): boolean {
    const isShown = elements.every(element => getComputedStyle(element).visibility !== 'hidden');
    const isBaselineReady =
      state.first !== undefined || baseline === 'first-frame' || document.fonts.status === 'loaded';
    return isShown && isBaselineReady;
  }

  function checkHasOrphanChevron(): boolean {
    const title = document.querySelector('[data-pending-title-menu]');
    return (
      title !== null &&
      getComputedStyle(title).visibility !== 'hidden' &&
      title.querySelector('[data-pending-title]')?.textContent === ''
    );
  }
}

/** Samples, every frame, which presentation shows and where the title and the anchoring prose sit. */
function startSwitchSampling(anchorProse: string): void {
  const browser = window as ModeSwitchWindow;
  browser.modeSwitch?.stop();
  const state = {frames: [] as SwitchFrame[], stop: () => cancelAnimationFrame(pending.frame)};
  const pending = {frame: 0};
  browser.modeSwitch = state;
  const isShown = (element: Element): boolean => element.closest('[inert]') === null;
  const sample = (): void => {
    const title = document.querySelector('main h1');
    const prose = [...document.querySelectorAll('[data-draft-cells] p')].find(
      element => isShown(element) && element.textContent === anchorProse
    );
    if (title !== null && prose !== undefined) {
      const text = document
        .createTreeWalker(title, NodeFilter.SHOW_TEXT, {
          acceptNode: node =>
            (node.textContent ?? '').trim() === '' ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT
        })
        .nextNode();
      const range = document.createRange();
      range.selectNodeContents(text ?? title);
      state.frames.push({
        hasCheckLine: [...document.querySelectorAll('[data-check-status-row]')].some(isShown),
        hasReader: [...document.querySelectorAll('[data-reader-section]')].some(isShown),
        titleLeft: range.getBoundingClientRect().left,
        titleTop: title.getBoundingClientRect().top,
        proseTop: prose.getBoundingClientRect().top
      });
    }
    pending.frame = requestAnimationFrame(sample);
  };
  pending.frame = requestAnimationFrame(sample);
}

/** @sideEffect Waits for the destination presentation to settle, then stops and reads the samples. */
async function readSwitchFrames(page: Page, destination: 'read' | 'edit'): Promise<SwitchFrame[]> {
  const isReader = destination === 'read';
  await page.waitForFunction(
    ({isReader, settled}) => {
      const frames = (window as ModeSwitchWindow).modeSwitch?.frames ?? [];
      const reached = frames.findIndex(frame => frame.hasReader === isReader);
      return reached >= 0 && frames.length - reached > settled;
    },
    {isReader, settled: SETTLED_SWITCH_FRAMES}
  );
  return page.evaluate(() => {
    const state = (window as ModeSwitchWindow).modeSwitch!;
    state.stop();
    return state.frames;
  });
}

/** @sideEffect Waits through browser layout and observer delivery. */
async function settlePaint(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const painted = Promise.withResolvers<void>();
    requestAnimationFrame(() => requestAnimationFrame(() => painted.resolve()));
    await painted.promise;
  });
}

/** @sideEffect Stops and reads the browser's layout measurements. */
async function expectStable(page: Page, precision: 'exact' | 'pending-swap' = 'exact'): Promise<void> {
  const measured = await page.evaluate(() => {
    const state = (window as LayoutWindow).layoutMeasurement;
    if (state === undefined) {
      throw new Error('No layout measurement started.');
    }
    state.stop();
    const {stop: _stop, ...measurement} = state;
    return measurement;
  });
  await test
    .info()
    .attach('layout-measurement', {body: JSON.stringify(measured), contentType: 'application/json'});
  const {first, last} = measured;
  if (first === undefined || last === undefined) {
    throw new Error('The measured anchors never painted together.');
  }
  if (precision === 'exact') {
    expect(last).toEqual(first);
    expect(measured.changes).toEqual([]);
  } else {
    expect(last).toHaveLength(first.length);
    for (const [index, after] of last.entries()) {
      expectPendingBox(first[index]!, after);
    }
    for (const {before, after} of measured.changes) {
      expectPendingBox(before, after);
    }
  }
  expect(measured.shifts).toEqual([]);
  expect(measured.hasOrphanChevron).toBe(false);
}

function expectPendingBox(before: Box, after: Box): void {
  for (const field of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(after[field] - before[field]), field).toBeLessThanOrEqual(MAX_PENDING_SWAP_DRIFT_PX);
  }
}

/** @sideEffect Samples chart geometry at every animation frame, including its pending paint. */
function sampleChartBoxes(specs: readonly ChartBoxSpec[]): void {
  const browser = window as ChartPaintWindow;
  browser.chartPaints = {};
  // Every paint is sampled, so the counter and current route stay mutable in this hot loop.
  const state = {frameIndex: 0, path: location.pathname};
  function sample(): void {
    if (state.path !== location.pathname) {
      state.path = location.pathname;
      browser.chartPaints = {};
    }
    for (const {cell, selector} of specs) {
      const figure = document.querySelector(selector);
      if (figure === null) {
        continue;
      }
      if (state.path.endsWith('/edit') && figure.closest('article[aria-label^="Cell "]') === null) {
        continue;
      }
      const {width, height} = figure.getBoundingClientRect();
      if (width === 0 || height === 0) {
        continue;
      }
      const frames = (browser.chartPaints![cell] ??= {});
      frames[state.frameIndex] = {width, height};
    }
    state.frameIndex += 1;
    requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
}
