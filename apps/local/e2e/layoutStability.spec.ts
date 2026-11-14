import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {choosePreview, gotoHydrated, openNotebookText, waitForHydration} from './page.fixture.ts';

/*
 * Types.
 */

type Box = {x: number; y: number; width: number; height: number};
type Shift = {value: number; recentInput: boolean; sources: string[]};
type Measurement = {
  first?: Box[];
  last?: Box[];
  changes: {selector: string; before: Box; after: Box}[];
  shifts: Shift[];
  supportsShifts: boolean;
  stop: () => void;
};
type LayoutWindow = Window & {layoutMeasurement?: Measurement};

/*
 * Constants.
 */

const TITLE = 'Phyllotaxis, or why sunflower seeds spiral by the golden angle, seed after seed';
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
const HEADING_ANCHORS = ['[data-page-bar]', 'main h1', 'main h1 + p'];
const FRAME_ANCHORS = ['iframe[title="View of cell drawing"]', '#cell-after'];
const DEEP_CELL = '#cell-section-32';
const VISIBLE_OFFSET = -40;

/*
 * Tests.
 */

test('opening a notebook keeps its first painted anchors still through editor hydration', async ({page}) => {
  await gotoHydrated(page, '/');
  const held = Promise.withResolvers<void>();
  await page.route('**/cellEditorView.ts*', async route => {
    await held.promise;
    await route.continue();
  });
  await page.addInitScript(startMeasurement, {selectors: OPENING_ANCHORS});
  try {
    await openNotebookText(page, 'layout.typerion.md', NOTEBOOK);
    await expect(page.getByRole('region', {name: 'Source of cell first', exact: true})).toBeVisible();
    await settlePaint(page);
    held.resolve();
    await expect(page.getByRole('textbox', {name: 'Source of cell first', exact: true})).toBeVisible();
    await expect(page.getByText('No type errors', {exact: true})).toBeVisible();
    await expect(page.getByText('No exports.', {exact: true})).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await settlePaint(page);
    await expectStable(page);
    await page.screenshot({path: test.info().outputPath('opened.png'), fullPage: true});
  } finally {
    held.resolve();
  }
});

test('Edit and Preview keep the heading and bar controls still in both directions', async ({
  page,
  isMobile
}) => {
  await openNotebookText(page, 'layout.typerion.md', NOTEBOOK);
  await expect(page.getByRole('textbox', {name: 'Source of cell first', exact: true})).toBeVisible();
  await expect(page.getByText('No type errors', {exact: true})).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settlePaint(page);
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  const summary = page.getByRole('textbox', {name: 'Description', exact: true});
  const before = [await title.boundingBox(), await summary.boundingBox()];
  const bar = page.locator('[data-page-bar]');
  const controls = isMobile
    ? [bar.getByRole('button', {name: 'More actions', exact: true})]
    : [
        bar.getByRole('radiogroup', {name: 'Mode', exact: true}),
        bar.getByRole('button', {name: /^(Light|Dark) mode$/})
      ];
  const boxes = await Promise.all(controls.map(control => control.boundingBox()));
  // Cell chrome deliberately changes between modes. Only the shared heading and bar stay identical.
  await page.evaluate(startMeasurement, {
    selectors: HEADING_ANCHORS,
    shiftScope: '[data-page-bar], main h1, main h1 + p'
  });
  await settlePaint(page);
  await choosePreview(page);
  const heading = page.getByRole('heading', {level: 1, name: TITLE, exact: true});
  await expect(heading).toBeVisible();
  await settlePaint(page);
  expect([
    await heading.locator('span').first().boundingBox(),
    await heading.locator('..').locator('p > span').boundingBox()
  ]).toEqual(before);
  expect(await Promise.all(controls.map(control => control.boundingBox()))).toEqual(boxes);
  await page.screenshot({path: test.info().outputPath('preview.png')});
  await page.keyboard.press('ControlOrMeta+e');
  await expect(title).toBeVisible();
  await expect(page.getByRole('textbox', {name: 'Source of cell first', exact: true})).toBeVisible();
  await settlePaint(page);
  expect([await title.boundingBox(), await summary.boundingBox()]).toEqual(before);
  expect(await Promise.all(controls.map(control => control.boundingBox()))).toEqual(boxes);
  await expectStable(page);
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
    await route.continue();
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
    await expect(page.getByText('No type errors', {exact: true})).toBeVisible();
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
  await expect(page.getByText('No type errors', {exact: true})).toBeAttached();
  await settlePaint(page);
  expect(await target.evaluate(cell => cell.getBoundingClientRect().top)).toBe(before);
  await expectStable(page);
});

/*
 * Helpers.
 */

/** @sideEffect Samples each painted anchor and observes shifts, including ones after a press. */
function startMeasurement({selectors, shiftScope}: {selectors: string[]; shiftScope?: string}): void {
  if (window.top !== window) {
    return;
  }
  const browser = window as LayoutWindow;
  browser.layoutMeasurement?.stop();
  const state: Measurement = {
    changes: [],
    shifts: [],
    supportsShifts: PerformanceObserver.supportedEntryTypes.includes('layout-shift'),
    stop: () => {
      cancelAnimationFrame(pending.frame);
      observer?.disconnect();
    }
  };
  browser.layoutMeasurement = state;
  const pending = {frame: 0};
  const sample = (): void => {
    const elements = selectors.map(selector => document.querySelector(selector));
    if (elements.every(element => element !== null)) {
      const boxes = elements.map(element => {
        const {x, y, width, height} = element!.getBoundingClientRect();
        return {x, y, width, height};
      });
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
            sources: {node?: Element}[];
          };
          if (
            state.first === undefined ||
            (shiftScope !== undefined &&
              !shift.sources.some(
                source =>
                  source.node?.closest(shiftScope) !== null && source.node?.closest(shiftScope) !== undefined
              ))
          ) {
            continue;
          }
          state.shifts = [
            ...state.shifts,
            {
              value: shift.value,
              recentInput: shift.hadRecentInput,
              sources: shift.sources.map(source => source.node?.outerHTML.slice(0, 300) ?? '')
            }
          ];
        }
      })
    : undefined;
  observer?.observe({type: 'layout-shift'});
  pending.frame = requestAnimationFrame(sample);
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
async function expectStable(page: Page): Promise<void> {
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
  expect(measured.first).toBeDefined();
  expect(measured.last).toEqual(measured.first);
  expect(measured.changes).toEqual([]);
  expect(measured.shifts).toEqual([]);
}
