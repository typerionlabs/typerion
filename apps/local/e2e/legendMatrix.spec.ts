import {chromium} from '@playwright/test';
import type {FrameLocator, Page} from '@playwright/test';
import {cacheTestAssets, reportTestAssets} from '@typerionlabs/config/testAssets';
import {preparePageRecording, recordPage} from '@typerionlabs/run/record';
import type {RecordedPage} from '@typerionlabs/runtime/page-recorder';

import {BASE_URL, E2E_PORT} from '../playwright.config.ts';
import {openNotebookText} from './page.fixture.ts';
import {PLOTLY_LOCK} from './plotly.fixture.ts';
import type {RecordingWindow} from './recording.fixture.tsx';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type Kind = 'vega' | 'altair' | 'matplotlib' | 'ggplot' | 'plotly' | 'ggplotly';
type Binding = 'bound' | 'native';
type Gesture = 'click' | 'shift' | 'double';

/*
 * Constants.
 */

const KINDS: readonly Kind[] = ['vega', 'altair', 'matplotlib', 'ggplot', 'plotly', 'ggplotly'];
const CATEGORIES = ['A', 'B', 'C'];
const DRAW_MS = 30_000;
const BRUSH_PADDING_PX = 4;
const RECORDS = new Map<Kind, RecordedPage>();
const RECORDING_DOCUMENT = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="/src/index.css">
<script type="module">
import RefreshRuntime from '/@react-refresh';
RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$ = () => {};
window.$RefreshSig$ = () => type => type;
window.__vite_plugin_react_preamble_installed__ = true;
</script><script type="module" src="/e2e/recording.fixture.tsx"></script>
</head><body><div id="reader"></div></body></html>`;

/*
 * Tests.
 */

// Each test opens its own page, and a test that finds no cached record captures its own, so a CI shard can
// take any of them.
test.describe.configure({mode: 'parallel'});

// Each reader is its own test, so a browser whose interpreter reruns slower still finishes each within the
// test budget.
for (const kind of KINDS) {
  const hasColorPick = kind !== 'ggplotly';

  test(`${kind} legends follow their pick contract in the editor`, async ({page}) => {
    await grantLocalNetwork(page);
    await openNotebookText(page, 'legend-matrix.typerion.md', notebook(kind));
    await page.getByRole('button', {name: 'Run cell native', exact: true}).click();
    await expect(figure(page, 'native').locator('svg').first()).toBeVisible({timeout: DRAW_MS});
    if (hasColorPick) {
      await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
      await expectPicked(page, []);
    }
    await exerciseNative(page, kind);
    if (hasColorPick) {
      await exerciseBound(page, kind);
    }
  });

  test(`${kind} legends follow their pick contract on a live reader`, async ({page}) => {
    await grantLocalNetwork(page);
    await mountReader(page, notebook(kind));
    await exerciseNative(page, kind);
    if (hasColorPick) {
      await exerciseBound(page, kind);
    }
  });

  test(`${kind} legends follow their pick contract on a recorded reader`, async ({page}) => {
    await grantLocalNetwork(page);
    await mountRecordedReader(page, kind);
    await exerciseRecordedMarks(page, kind);
    await exerciseNative(page, kind);
    await expect(page.getByTitle('Notebook runtime')).not.toHaveAttribute('src');
    if (hasColorPick) {
      const frame = figure(page, 'bound');
      await legend(page, frame, kind, 'A', 'click');
      await expect(page.getByTitle('Notebook runtime')).toHaveAttribute('src', /runtime\.html/);
      await expectPicked(page, ['A']);
      await expect(page.locator('[data-display-cell="bound"]')).toHaveAttribute(
        'data-display-state',
        'ready'
      );
      await legend(page, frame, kind, 'A', 'click');
      await expectPicked(page, []);
    }
  });
}

for (const kind of KINDS.filter(kind => kind !== 'ggplotly')) {
  for (const gesture of ['shift', 'double'] as const) {
    test(`${kind} recorded first ${gesture} follows its chips`, async ({page}) => {
      await grantLocalNetwork(page);
      const record = await mountRecordedReader(page, kind);
      if (gesture === 'shift') {
        await legend(page, figure(page, 'bound'), kind, 'A', gesture);
        await page.getByRole('table').filter({hasText: 'selection'}).scrollIntoViewIfNeeded();
        await expectPicked(page, ['A']);
        return;
      }
      const expected = await firstDoubleSelection(page, kind, 'chips');
      await restoreRecord(page, record);
      expect(await firstDoubleSelection(page, kind, 'legend')).toBe(expected);
    });
  }
}

/*
 * Helpers.
 */

/** @sideEffect Grants Chromium's local network permission, which only Chromium asks for. */
async function grantLocalNetwork(page: Page): Promise<void> {
  if (page.context().browser()?.browserType().name() === 'chromium') {
    await page.context().grantPermissions(['local-network-access'], {origin: BASE_URL});
  }
}

async function mountRecordedReader(page: Page, kind: Kind): Promise<RecordedPage> {
  const text = notebook(kind);
  const previous = RECORDS.get(kind);
  if (previous !== undefined) {
    await mountReader(page, text, previous);
    await expect(page.getByTitle('Notebook runtime')).not.toHaveAttribute('src');
    return previous;
  }
  await mountReader(page, text);
  const record = await readRecord(page, kind, text);
  await restoreRecord(page, record);
  return record;
}

async function restoreRecord(page: Page, record: RecordedPage): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(
    record => (window as unknown as RecordingWindow).recordingFixture.restore(record),
    record
  );
  await expect(page.getByTitle('Notebook runtime')).not.toHaveAttribute('src');
}

async function firstDoubleSelection(page: Page, kind: Kind, source: 'chips' | 'legend'): Promise<string> {
  const chips = page.getByRole('group', {name: 'Kinds', exact: true});
  if (source === 'chips') {
    await chips.getByRole('checkbox', {name: 'A', exact: true}).click({clickCount: 2});
  } else {
    await legend(page, figure(page, 'bound'), kind, 'A', 'double');
  }
  await expect(page.getByTitle('Notebook runtime')).toHaveAttribute('src', /runtime\.html/);
  await chips.getByRole('checkbox', {name: 'B', exact: true}).click();
  const readout = page.getByRole('table').filter({hasText: 'selection'}).getByRole('cell');
  await readout.scrollIntoViewIfNeeded();
  await expect(readout).toHaveText(/^(B|A,B)$/);
  const selected = await readout.innerText();
  await legend(page, figure(page, 'bound'), kind, 'B', 'click');
  await expect(readout).toHaveText(selected === 'B' ? 'all' : 'A');
  return selected;
}

async function readRecord(page: Page, kind: Kind, text: string): Promise<RecordedPage> {
  const previous = RECORDS.get(kind);
  if (previous !== undefined) {
    return previous;
  }
  const record = await captureRecord(page, text);
  expect(record.stuck).toEqual([]);
  expect(record.manifest.cells.filter(([, cell]) => cell.status !== 'finished')).toEqual([]);
  RECORDS.set(kind, record);
  return record;
}

async function exerciseRecordedMarks(page: Page, kind: Kind): Promise<void> {
  if (kind === 'ggplotly') {
    return;
  }
  await figure(page, 'bound').locator('[data-display]').focus();
  await page.keyboard.press('Escape');
  if (kind !== 'vega' && kind !== 'altair') {
    return;
  }
  const mark = figure(page, 'bound').locator('.role-mark path').first();
  const box = await mark.boundingBox();
  if (box === null) {
    throw new Error('The recorded mark has no bounds.');
  }
  await page.mouse.move(box.x - BRUSH_PADDING_PX, box.y - BRUSH_PADDING_PX);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + BRUSH_PADDING_PX, box.y + box.height + BRUSH_PADDING_PX, {
    steps: 5
  });
  await page.mouse.up();
}

async function mountReader(page: Page, text: string, record?: RecordedPage): Promise<void> {
  await page.route('**/legend-matrix-reader', route =>
    route.fulfill({contentType: 'text/html', body: RECORDING_DOCUMENT})
  );
  await preparePageRecording(page);
  await page.goto('/legend-matrix-reader');
  await page.waitForFunction(() => 'mountRecording' in window);
  await page.evaluate(
    async ({text, sandboxOrigin, record}) => {
      await (window as unknown as RecordingWindow).mountRecording(text, sandboxOrigin, record);
    },
    {text, sandboxOrigin: `http://legend.localhost:${E2E_PORT + 1}`, record}
  );
}

async function captureRecord(page: Page, text: string) {
  if (page.context().browser()?.browserType().name() === 'chromium') {
    return recordPage(page, {runTimeoutMs: DRAW_MS, pictureSignal: AbortSignal.abort()});
  }
  const recorder = await chromium.launch({channel: 'chromium'});
  try {
    const context = await recorder.newContext({baseURL: BASE_URL});
    try {
      await cacheTestAssets({context});
      await context.grantPermissions(['local-network-access'], {origin: BASE_URL});
      const recordingPage = await context.newPage();
      await mountReader(recordingPage, text);
      return await recordPage(recordingPage, {runTimeoutMs: DRAW_MS, pictureSignal: AbortSignal.abort()});
    } finally {
      reportTestAssets({context});
      await context.close();
    }
  } finally {
    await recorder.close();
  }
}

function notebook(kind: Kind): string {
  const language = readLanguage(kind);
  const bindings: readonly Binding[] = kind === 'ggplotly' ? ['native'] : ['bound', 'native'];
  const cells = bindings.map(
    binding => `\`\`\`${language} {#${binding} read="output"}\n${source(kind, binding)}\n\`\`\``
  );
  const consumer =
    kind === 'ggplotly' ? '' : `\`\`\`${language} {#reader read="output"}\n${readout(kind)}\n\`\`\``;
  return `---\ntyperion: 1\ntitle: Legend matrix\n---\n\n${cells.join('\n\n')}\n\n${consumer}\n\n\`\`\`python {#deferred read="output"}\nanswer = 1\n\`\`\`\n\n${PLOTLY_LOCK}`;
}

function readLanguage(kind: Kind): 'ts' | 'python' | 'r' {
  if (kind === 'vega') {
    return 'ts';
  }
  return kind === 'ggplot' || kind === 'ggplotly' ? 'r' : 'python';
}

function source(kind: Kind, binding: Binding): string {
  if (kind === 'ggplot' || kind === 'ggplotly') {
    return rSource(kind, binding);
  }
  if (kind === 'vega') {
    const spec = `{data: {values: [{kind: 'A', x: 1, y: 2}, {kind: 'B', x: 2, y: 3}, {kind: 'C', x: 3, y: 4}]}, width: 280, height: 140, mark: 'point', encoding: {x: {field: 'x', type: 'quantitative'}, y: {field: 'y', type: 'quantitative'}, color: {field: 'kind', type: 'nominal'}}}`;
    const vegaOptions = binding === 'bound' ? ", {pick: 'color', label: 'Kinds'}" : '';
    const declaration = binding === 'bound' ? 'export const picked = ' : '';
    return `import {chart} from 'typerion:view';\n${declaration}chart(${spec}${vegaOptions});`;
  }
  return pythonSource(kind, binding);
}

function pythonSource(kind: 'altair' | 'matplotlib' | 'plotly', binding: Binding): string {
  const options = binding === 'bound' ? ", pick='color', label='Kinds'" : '';
  const assignment = binding === 'bound' ? 'picked = ' : '';
  const exports = binding === 'bound' ? "\n__all__ = ['picked']" : '';
  if (kind === 'altair') {
    return `import altair as alt\nfrom typerion.view import chart\nrows = [{'kind': k, 'x': i, 'y': i + 1} for i, k in enumerate(['A', 'B', 'C'])]\n${assignment}chart(alt.Chart(alt.Data(values=rows)).mark_point().encode(x='x:Q', y='y:Q', color='kind:N').properties(width=280, height=140)${options})${exports}`;
  }
  if (kind === 'matplotlib') {
    return `import matplotlib.pyplot as plt\nfrom typerion.view import chart\nfigure, axes = plt.subplots(figsize=(5, 2.8))\nfor i, k in enumerate(['A', 'B', 'C']):\n    axes.plot([1, 2], [i, i + 1], label=k)\naxes.legend(title='Kind')\n${assignment}chart(figure${options})${exports}`;
  }
  return `import plotly.graph_objects as go\nfrom typerion.view import chart\nfigure = go.Figure([go.Scatter(x=[1, 2], y=[i, i + 1], name=k) for i, k in enumerate(['A', 'B', 'C'])])\nfigure.update_layout(height=240)\n${assignment}chart(figure${options})${exports}`;
}

function rSource(kind: 'ggplot' | 'ggplotly', binding: Binding): string {
  const drawing = kind === 'ggplotly' ? 'plotly::ggplotly(figure)' : 'figure';
  const rOptions = binding === 'bound' ? ', pick="color", label="Kinds"' : '';
  const rAssignment = binding === 'bound' ? "#' @export\npicked <- " : '';
  return `library(ggplot2)\nrows <- data.frame(kind=rep(c("A", "B", "C"), each=2), x=rep(c(1,2), 3), y=1:6)\nfigure <- ggplot(rows, aes(x, y, color=kind)) + geom_point()\n${rAssignment}typerion::chart(${drawing}${rOptions})`;
}

function readout(kind: Kind): string {
  if (kind === 'vega') {
    return `import {picked} from 'cell:bound';\nimport {table} from 'typerion:view';\nconst value = picked.get();\ntable([{selection: value.isPicked ? String(value.categories) : 'all'}]);`;
  }
  if (kind === 'ggplot') {
    return `picked <- cell.bound::picked\ntyperion::table(data.frame(selection=if (picked$is_picked) paste(picked$categories, collapse=',') else 'all'))`;
  }
  return `from cell.bound import picked\nfrom typerion.view import table\ncategories = picked.categories\nassert categories is not None\ntable([{'selection': ','.join(str(value) for value in categories) if picked.is_picked else 'all'}])`;
}

function figure(page: Page, binding: Binding): FrameLocator {
  return page.frameLocator(`iframe[title="Figure of cell ${binding}"]`);
}

async function legend(
  page: Page,
  frame: FrameLocator,
  kind: Kind,
  category: string,
  gesture: Gesture
): Promise<void> {
  const entry =
    kind === 'plotly' || kind === 'ggplotly'
      ? frame
          .locator('.legend .traces')
          .filter({has: frame.getByText(category, {exact: true})})
          .locator('.legendtoggle')
      : frame.getByText(category, {exact: true});
  await expect(entry).toBeVisible({timeout: DRAW_MS});
  await expect(frame.owner().locator('xpath=ancestor::figure')).toHaveAttribute(
    'data-display-state',
    'ready'
  );
  await page.mouse.move(0, 0);
  await frame.owner().scrollIntoViewIfNeeded();
  const modifiers = gesture === 'shift' ? ['Shift' as const] : [];
  const clickCount = gesture === 'double' ? 2 : 1;
  if (kind === 'plotly' || kind === 'ggplotly') {
    await entry.click({clickCount, modifiers});
    return;
  }
  const svg = frame.locator('[data-display] > svg');
  const [entryBox, svgBox] = await Promise.all([entry.boundingBox(), svg.boundingBox()]);
  if (entryBox === null || svgBox === null) {
    throw new Error('The legend entry or its drawing has no bounds.');
  }
  await svg.click({
    position: {
      x: entryBox.x + entryBox.width / 2 - svgBox.x,
      y: entryBox.y + entryBox.height / 2 - svgBox.y
    },
    clickCount,
    modifiers
  });
}

async function expectPicked(page: Page, values: readonly string[]): Promise<void> {
  const chips = page.getByRole('group', {name: 'Kinds', exact: true});
  await expect(chips.getByRole('checkbox', {checked: true}).locator('xpath=ancestor::label')).toHaveText([
    ...values
  ]);
  await expect(page.getByRole('table').filter({hasText: 'selection'}).getByRole('cell')).toHaveText(
    values.length === 0 ? 'all' : values.join(',')
  );
  for (const category of CATEGORIES) {
    const label = figure(page, 'bound').getByText(category, {exact: true});
    const expected = values.length === 0 || values.includes(category) ? 1 : 0.35;
    await expect
      .poll(() =>
        label.evaluate(element => {
          const entry = element.closest('.legend .traces') ?? element;
          return Number(getComputedStyle(entry).opacity);
        })
      )
      .toBe(expected);
  }
}

async function exerciseBound(page: Page, kind: Kind): Promise<void> {
  const frame = figure(page, 'bound');
  await expectPicked(page, []);
  for (const [category, gesture, expected] of [
    ['A', 'click', ['A']],
    ['B', 'click', ['A', 'B']],
    ['A', 'click', ['B']],
    ['B', 'click', []],
    ['C', 'shift', ['C']],
    ['B', 'click', ['B', 'C']],
    ['B', 'click', ['C']],
    ['C', 'shift', []],
    ['A', 'double', []]
  ] as const) {
    await legend(page, frame, kind, category, gesture);
    await expectPicked(page, expected);
  }
  await page
    .getByRole('group', {name: 'Kinds', exact: true})
    .getByRole('checkbox', {name: 'B', exact: true})
    .click();
  await expectPicked(page, ['B']);
  await legend(page, frame, kind, 'B', 'click');
  await expectPicked(page, []);
}

async function exerciseNative(page: Page, kind: Kind): Promise<void> {
  const frame = figure(page, 'native');
  const isPlotly = kind === 'plotly' || kind === 'ggplotly';
  const readState = () =>
    frame
      .locator(isPlotly ? '.legend .traces' : 'svg')
      .evaluateAll(elements =>
        elements.map(element => ({opacity: getComputedStyle(element).opacity, text: element.textContent}))
      );
  await expect(frame.locator('svg').first()).toBeVisible({timeout: DRAW_MS});
  const initial = await readState();
  for (const [index, gesture] of (['click', 'click', 'shift', 'click', 'double'] as const).entries()) {
    await legend(page, frame, kind, 'A', gesture);
    if (isPlotly) {
      const toggled = index % 2 === 1 ? ['1', '1', '1'] : ['0.5', '1', '1'];
      const expected = gesture === 'double' ? ['1', '0.5', '0.5'] : toggled;
      await expect.poll(async () => (await readState()).map(entry => entry.opacity)).toEqual(expected);
    } else {
      expect(await readState()).toEqual(initial);
    }
  }
  if (isPlotly) {
    await legend(page, frame, kind, 'A', 'double');
    await expect.poll(async () => (await readState()).map(entry => entry.opacity)).toEqual(['1', '1', '1']);
  }
}
