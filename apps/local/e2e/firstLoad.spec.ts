import {gzipSync} from 'node:zlib';

import {expect, test} from '@playwright/test';
import type {APIRequestContext} from '@playwright/test';

/*
 * Types.
 */

type FirstLoad = {readonly preloads: number; readonly gzipKb: number};

/*
 * Constants.
 */

const KB = 1024;

/**
 * Every script a page's head preloads enters a phone's first paint, so each page holds what its first
 * paint and first press need under a budget, set at its measured build plus a small margin.
 */
const BUDGETS: readonly {readonly path: string; readonly preloads: number; readonly gzipKb: number}[] = [
  {path: '/', preloads: 6, gzipKb: 310},
  {path: '/examples/typescript-imports', preloads: 32, gzipKb: 450}
];

const PRELOAD_PATTERN = /<link rel="modulepreload" href="([^"]+)"/g;

/*
 * Tests.
 */

for (const budget of BUDGETS) {
  test(`${budget.path} preloads no more than its first load needs`, async ({request}) => {
    const load = await readFirstLoad(request, budget.path);
    expect(load.preloads).toBeLessThanOrEqual(budget.preloads);
    expect(load.gzipKb).toBeLessThanOrEqual(budget.gzipKb);
  });
}

/*
 * Helpers.
 */

/** The page's preloaded scripts: how many, and their weight as a host that gzips them sends it. */
async function readFirstLoad(request: APIRequestContext, path: string): Promise<FirstLoad> {
  const page = await request.get(path);
  expect(page.status(), path).toBe(200);
  const hrefs = [...(await page.text()).matchAll(PRELOAD_PATTERN)].map(match => match[1]);
  const sizes = await Promise.all(
    hrefs.map(async href => {
      const script = await request.get(href);
      expect(script.status(), href).toBe(200);
      return gzipSync(await script.body()).length;
    })
  );
  return {preloads: hrefs.length, gzipKb: sizes.reduce((total, size) => total + size, 0) / KB};
}
