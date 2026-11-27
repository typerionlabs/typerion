import type {Route} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const LIBRARY_URL = 'https://cdn.jsdelivr.net/npm/vega-embed@7.3.0/build/vega-embed.min.js';
const RUN_MS = 90_000;
const NOTEBOOK = `---
typerion: 1
title: Chart recovery
---

\`\`\`ts {#bars}
import {chart} from 'typerion:view';
chart({$schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{month: 'Jan', rain: 251}, {month: 'Feb', rain: 120}]}, mark: 'bar',
  encoding: {x: {field: 'month', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}}});
\`\`\`
`;

/*
 * Tests.
 */

test('a chart recovers a dropped library in a fresh frame', async ({page}) => {
  const seen = {loads: 0};
  await page.route(LIBRARY_URL, async route => {
    seen.loads += 1;
    if (seen.loads === 1) {
      await route.abort('failed');
      return;
    }
    await route.fallback();
  });
  await openNotebookText(page, 'chart.typerion.md', NOTEBOOK);
  await expect(page.frameLocator('iframe[title="Figure of cell bars"]').locator('svg').first()).toBeVisible({
    timeout: RUN_MS
  });
  expect(seen.loads).toBe(2);
});

test('a chart recovers a library that stopped arriving in a fresh frame', async ({page}) => {
  const held: {route?: Route; loads: number} = {loads: 0};
  await page.route(LIBRARY_URL, async route => {
    held.loads += 1;
    if (held.loads === 1) {
      held.route = route;
      return;
    }
    await route.fallback();
  });
  await openNotebookText(page, 'chart.typerion.md', NOTEBOOK);
  await expect(page.frameLocator('iframe[title="Figure of cell bars"]').locator('svg').first()).toBeVisible({
    timeout: RUN_MS
  });
  expect(held.loads).toBe(2);
  await held.route?.abort().catch(() => undefined);
});

test('a chart whose CDN refuses twice offers Retry and then draws', async ({page}) => {
  const seen = {loads: 0};
  await page.route(LIBRARY_URL, async route => {
    seen.loads += 1;
    if (seen.loads <= 2) {
      await route.fulfill({status: 403});
      return;
    }
    await route.fallback();
  });
  await openNotebookText(page, 'chart.typerion.md', NOTEBOOK);
  const notice = page.getByRole('article', {name: 'Cell bars', exact: true}).getByRole('alert');
  await expect(notice).toBeVisible({timeout: RUN_MS});
  expect(seen.loads).toBe(2);
  await notice.getByRole('button', {name: 'Retry', exact: true}).click();
  await expect(page.frameLocator('iframe[title="Figure of cell bars"]').locator('svg').first()).toBeVisible({
    timeout: RUN_MS
  });
  await expect(notice).toHaveCount(0);
  expect(seen.loads).toBe(3);
});

test('a loaded chart library that cannot draw reports a drawing error without Retry', async ({page}) => {
  await openNotebookText(page, 'chart.typerion.md', NOTEBOOK.replace("mark: 'bar'", "mark: 'not-a-mark'"));
  const notice = page.getByRole('article', {name: 'Cell bars', exact: true}).getByRole('alert');
  await expect(notice).toBeVisible({timeout: RUN_MS});
  await expect(notice.getByRole('button')).toHaveCount(0);
});
