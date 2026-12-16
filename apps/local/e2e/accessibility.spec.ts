/*
 * Every page of the local app, and a notebook with one of each control in Edit and in Preview, passes
 * axe in light and dark.
 */

import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

import type {Page} from '@playwright/test';

import {
  choosePreview,
  gotoHydrated,
  openNotebookText,
  openSidebar,
  waitForHydration
} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type Violation = {readonly id: string; readonly targets: readonly string[]};

/*
 * Constants.
 */

const AXE_PATH = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

/** One of each control, a table and a chart a reader picks from, and a text cell that reads a value. */
const EVERY_CONTROL_PATH = fileURLToPath(new URL('./everyControl.typerion.md', import.meta.url));

const EDIT_PATH = /\/drafts\/[a-z2-7]+\/edit$/;

const COLOR_SCHEMES = ['light', 'dark'] as const;

/** Every library article, with the controls, views and charts they hold between them, and a constants set. */
const LIBRARY_PATHS = [
  '/examples/stars',
  '/examples/orbits',
  '/examples/sailing',
  '/examples/phyllotaxis',
  '/examples/exoplanets',
  '/examples/frameworks',
  '/examples/graphics',
  '/examples/packages',
  '/examples/text-cells',
  '/examples/data-cells',
  '/examples/sql-cells',
  '/examples/diagrams',
  '/examples/python-packages',
  '/examples/maps',
  '/examples/files',
  '/examples/r-packages',
  '/examples/parts-and-flows',
  '/examples/over-time-and-spread',
  '/examples/comparing',
  '/examples/typescript-imports',
  '/examples/charts',
  '/examples/r-imports',
  '/examples/python-imports',
  '/constants/math'
] as const;

/** A library article's first visit prepares it on the server, compile tools included. */
const PREPARE_MS = 60_000;

/** A cell's controls render once its first run settles, which a cold sandbox can take a while to reach. */
const CONTROLS_MS = 30_000;

/*
 * Tests.
 */

for (const colorScheme of COLOR_SCHEMES) {
  test(`in ${colorScheme}, an optional new-notebook example passes axe before and after acceptance`, async ({
    page
  }, testInfo) => {
    await page.emulateMedia({colorScheme});
    await gotoHydrated(page, '/');
    await (await openSidebar(page)).getByRole('button', {name: 'New notebook', exact: true}).click();
    const source = page.getByRole('textbox', {name: 'Source of cell cell-1', exact: true});
    await expect(source).toBeFocused();
    await expect(page.locator('[data-example-ghost]')).toBeVisible();
    // React Aria's temporary focus announcements can outlive the page labels they reference.
    await expect(page.locator('[role="log"] > [role="img"]')).toHaveCount(0);
    expect(await readViolations(page)).toEqual([]);
    if (testInfo.project.name === 'phone') {
      await page.getByRole('button', {name: 'Use this example', exact: true}).click();
    } else {
      await source.press('Tab');
    }
    await expect(page.locator('[data-example-ghost]')).toHaveCount(0);
    await expect(source).toBeFocused();
    await expect(page.locator('[role="log"] > [role="img"]')).toHaveCount(0);
    expect(await readViolations(page)).toEqual([]);
  });

  test(`in ${colorScheme}, the front page, Settings and a missing page pass axe`, async ({page}) => {
    await page.emulateMedia({colorScheme});
    await gotoHydrated(page, '/');
    expect(await readViolations(page)).toEqual([]);
    const sidebar = await openSidebar(page);
    await sidebar.getByRole('button', {name: 'Settings', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Settings', exact: true}).click();
    const settings = page.getByRole('dialog', {name: 'Settings', exact: true});
    await expect(settings).toBeVisible();
    expect(await readViolations(page)).toEqual([]);
    await settings.getByRole('button', {name: 'Close dialog', exact: true}).click();
    await expect(settings).toBeHidden();

    await page.goto('/no/such/page');
    await waitForHydration(page);
    expect(await readViolations(page)).toEqual([]);
  });

  test(`in ${colorScheme}, every library article and a constants set pass axe`, async ({page}) => {
    test.setTimeout(PREPARE_MS * LIBRARY_PATHS.length);
    await page.emulateMedia({colorScheme});
    for (const path of LIBRARY_PATHS) {
      await gotoHydrated(page, path);
      expect(await readViolations(page)).toEqual([]);
    }
  });

  test(`in ${colorScheme}, a notebook with every control passes axe in Edit and in Preview`, async ({
    page
  }) => {
    await page.emulateMedia({colorScheme});
    await gotoHydrated(page, '/');
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('main').getByText('Open…', {exact: true}).click();
    await (await choosing).setFiles(EVERY_CONTROL_PATH);
    await expect(page).toHaveURL(EDIT_PATH);
    await expect(page.getByRole('slider', {name: 'Speed'})).toBeVisible({timeout: CONTROLS_MS});
    if (test.info().project.use.isMobile === true) {
      expect(await readViolations(page)).toEqual([]);
    }

    const sidebar = await openSidebar(page);
    expect(await readViolations(page)).toEqual([]);
    if (test.info().project.use.isMobile === true) {
      await sidebar.getByRole('button', {name: 'Hide sidebar', exact: true}).click();
      await expect(sidebar).toBeHidden();
    }

    await choosePreview(page);
    await expect(page.getByRole('slider', {name: 'Speed'})).toBeVisible({timeout: CONTROLS_MS});
    expect(await readViolations(page)).toEqual([]);
  });
}

test('a run speaks its outcome and a drawn chart has a name in Edit and Preview', async ({page}) => {
  await openNotebookText(
    page,
    'spoken.typerion.md',
    `---
typerion: 1
title: Spoken outcomes
summary: ""
---

\`\`\`ts {#answer}
console.log(7 * 8);
\`\`\`

\`\`\`ts {#weather}
import {chart} from 'typerion:view';
chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  title: 'Daily rain',
  data: {values: [{day: 'Mon', rain: 3}, {day: 'Tue', rain: 1}]},
  mark: 'bar',
  encoding: {x: {field: 'day', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}}
});
\`\`\`
`
  );
  await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
  const run = page.getByRole('button', {name: 'Run cell answer', exact: true});
  await run.click();
  const polite = page.locator('[role="log"][aria-live="polite"]');
  await expect(polite).toContainText('Cell answer finished: 56');
  await expect(run).toBeFocused();
  const session = await page.context().newCDPSession(page);
  const tree = await session.send('Accessibility.getFullAXTree');
  await session.detach();
  const message = tree.nodes.find(node => node.name?.value === 'Cell answer finished: 56');
  expect(message).toBeDefined();
  const entry = tree.nodes.find(node => node.nodeId === message?.parentId);
  const log = tree.nodes.find(node => node.nodeId === entry?.parentId);
  expect(log?.role?.value).toBe('log');
  expect(log?.properties).toContainEqual({name: 'live', value: {type: 'token', value: 'polite'}});
  const cell = page.getByRole('article', {name: 'Cell answer'});
  const output = cell.getByRole('region', {name: 'Output of cell answer'});
  await expect(output.getByRole('list', {name: 'Console output'})).toHaveText('56');
  const snapshot = await cell.ariaSnapshot();
  expect(snapshot.indexOf('region "Output of cell answer"')).toBeGreaterThan(
    snapshot.indexOf('textbox "Source of cell answer"')
  );
  const chart = page.getByRole('figure', {name: 'Daily rain. bar chart of Rain by Day. Cell weather.'});
  await expect(chart).toBeVisible();
  await expect(chart).toHaveAccessibleDescription('Use Show data to read the chart’s values.');
  expect(await chart.ariaSnapshot()).toContain('Daily rain');
  await choosePreview(page);
  await expect(chart).toBeVisible();
  await page.screenshot({path: test.info().outputPath('spoken-figures.png'), fullPage: true});
});

/*
 * Helpers.
 */

/**
 * What axe finds on the page's own document, each rule with the elements it names. A cell's sandboxed
 * frame is another origin, which the runtime's own suites check.
 * @sideEffect Adds axe's script to the page.
 */
async function readViolations(page: Page): Promise<readonly Violation[]> {
  await page.addScriptTag({path: AXE_PATH});
  return page.evaluate(async () => {
    const {violations} = await (
      window as unknown as {
        axe: {run: (context: Document) => Promise<{violations: {id: string; nodes: {target: string[]}[]}[]}>};
      }
    ).axe.run(document);
    return violations.map(violation => ({
      id: violation.id,
      targets: violation.nodes.map(node => node.target.join(' '))
    }));
  });
}
