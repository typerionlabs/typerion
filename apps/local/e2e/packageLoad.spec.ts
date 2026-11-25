import type {Page, Route} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const PACKAGE_URL = 'https://esm.sh/d3-format@3.1.0?target=es2022';
const RUN_MS = 90_000;
const PATIENT_MS = 35_000;
const NOTEBOOK = `---
typerion: 1
title: Package recovery
---

\`\`\`ts {#amount}
import {format} from 'd3-format';
export const amount = format(',')(1234);
\`\`\`

\`\`\`toml {.lock}
[npm]
d3-format = "3.1.0"
\`\`\`
`;

const READER_NOTEBOOK = NOTEBOOK.replace(
  '```ts {#amount}',
  `\`\`\`ts {#level}
import {slider} from 'typerion:input';
export const level = slider({label: 'Level', min: 0, max: 10, value: 3, step: 1});
\`\`\`

\`\`\`ts {#rows}
import {table} from 'typerion:view';
export const picked = table([{day: 'Mon'}, {day: 'Tue'}], {select: 'many', key: 'day'});
\`\`\`

\`\`\`ts {#amount}`
).replace(
  "export const amount = format(',')(1234);",
  `import {level} from 'cell:level';
import {picked} from 'cell:rows';
export const amount = format(',')(level.get() * 1000) + ' for ' + picked.get().map(row => row.day).join(', ');`
);

/*
 * Tests.
 */

test('a dropped package runs once from a fresh runtime', async ({page}) => {
  const seen = {loads: 0};
  await routePackage(page, async route => {
    seen.loads += 1;
    if (seen.loads === 1) {
      await route.abort('failed');
      return;
    }
    await route.fallback();
  });
  await openNotebookText(page, 'packages.typerion.md', NOTEBOOK);
  await expectAmount(page, '"1,234"');
  expect(seen.loads).toBe(2);
});

test('a package that stops arriving runs from a fresh runtime', async ({page}) => {
  const held: {route?: Route; loads: number} = {loads: 0};
  await routePackage(page, async route => {
    held.loads += 1;
    if (held.loads === 1) {
      held.route = route;
      return;
    }
    await route.fallback();
  });
  await openNotebookText(page, 'packages.typerion.md', NOTEBOOK);
  await expectAmount(page, '"1,234"');
  expect(held.loads).toBe(2);
  await held.route?.abort().catch(() => undefined);
});

test('a repeated CDN 403 names the package and manual Retry runs it', async ({page}) => {
  const seen = {loads: 0};
  await routePackage(page, async route => {
    seen.loads += 1;
    if (seen.loads <= 2) {
      await route.fulfill({status: 403});
      return;
    }
    await route.fallback();
  });
  await openNotebookText(page, 'packages.typerion.md', NOTEBOOK);
  const output = page.getByRole('region', {name: 'Output of cell amount'});
  await expect(output).toContainText("Package `d3-format@3.1.0` couldn't load from esm.sh.", {
    timeout: RUN_MS
  });
  await expect(output).toContainText('choose Retry runtime');
  await expect(page.getByRole('button', {name: 'Retry runtime', exact: true})).toBeVisible();
  await expect.poll(() => seen.loads).toBe(2);
  await page.getByRole('button', {name: 'Retry runtime', exact: true}).click();
  await expectAmount(page, '"1,234"');
  expect(seen.loads).toBe(3);
});

test('a waiting cell body is not mistaken for a stalled package', async ({page}) => {
  await page.clock.install();
  await openNotebookText(
    page,
    'patient.typerion.md',
    `---\ntyperion: 1\n---\n\n\`\`\`ts {#patient}\nconst held = new Promise(resolve => setTimeout(resolve, ${PATIENT_MS}));\nconsole.log('The body is waiting.');\nawait held;\nexport const waited = true;\n\`\`\`\n`
  );
  const original = await page.locator('iframe[title="Notebook runtime"]').elementHandle();
  await expect(page.getByRole('region', {name: 'Output of cell patient'})).toContainText(
    'The body is waiting.',
    {
      timeout: RUN_MS
    }
  );
  await page.clock.runFor(PATIENT_MS);
  await expect(page.getByRole('region', {name: 'Output of cell patient'})).toContainText('true', {
    timeout: RUN_MS
  });
  expect(await original?.evaluate(frame => frame.isConnected)).toBe(true);
});

test('reader controls and picks survive automatic package recovery', async ({page}) => {
  const held: {route?: Route; loads: number} = {loads: 0};
  await routePackage(page, async route => {
    held.loads += 1;
    if (held.loads === 1) {
      held.route = route;
      return;
    }
    await route.fallback();
  });
  await openNotebookText(page, 'reader.typerion.md', READER_NOTEBOOK);
  await expect.poll(() => held.route !== undefined).toBe(true);
  await page.getByRole('slider', {name: 'Level', exact: true}).fill('7');
  const tuesday = page.getByRole('checkbox', {name: 'Select Tue', exact: true});
  await tuesday.focus();
  await tuesday.press('Space');
  await expect(tuesday).toBeChecked();
  await held.route!.abort('failed');
  await expectAmount(page, '7,000 for Tue');
  await expect(page.getByRole('slider', {name: 'Level', exact: true})).toHaveValue('7');
  await expect(page.getByRole('checkbox', {name: 'Select Tue', exact: true})).toBeChecked();
  expect(held.loads).toBe(2);
});

/*
 * Helpers.
 */

/** @sideEffect Routes runtime imports while leaving the checker's HEAD request intact. */
async function routePackage(page: Page, handle: (route: Route) => Promise<void>): Promise<void> {
  await page.route(PACKAGE_URL, async route => {
    if (route.request().method() === 'HEAD') {
      await route.fallback();
      return;
    }
    await handle(route);
  });
}

/** @sideEffect Waits for the real cell's exported value. */
async function expectAmount(page: Page, value: string): Promise<void> {
  await expect(page.getByRole('region', {name: 'Output of cell amount'})).toContainText(value, {
    timeout: RUN_MS
  });
}
