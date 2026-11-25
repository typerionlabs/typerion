import {gzipSync} from 'node:zlib';

import type {APIRequestContext} from '@playwright/test';

import {expect, test} from './test.fixture.ts';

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
  {path: '/', preloads: 5, gzipKb: 316},
  {path: '/examples/typescript-imports', preloads: 29, gzipKb: 450}
];

/** Every `<link>` and `<script>` tag of a page, whose attributes come in any order. */
const TAG_PATTERN = /<(link|script)\b([^>]*)>/g;

const ATTRIBUTE_PATTERN = /([\w-]+)(?:="([^"]*)")?/g;

/*
 * Tests.
 */

for (const budget of BUDGETS) {
  test(`${budget.path} preloads no more than its first load needs`, async ({request}) => {
    const load = await readFirstLoad(request, budget.path);
    expect(load.preloads).toBeGreaterThan(0);
    expect(load.preloads).toBeLessThanOrEqual(budget.preloads);
    expect(load.gzipKb).toBeLessThanOrEqual(budget.gzipKb);
  });
}

/*
 * Helpers.
 */

/**
 * The page's first-load scripts, its module preloads and its entry: how many, and their weight as a host
 * that gzips them sends it.
 */
async function readFirstLoad(request: APIRequestContext, path: string): Promise<FirstLoad> {
  const page = await request.get(path);
  expect(page.status(), path).toBe(200);
  const hrefs = readFirstLoadScripts(await page.text());
  const sizes = await Promise.all(
    hrefs.map(async href => {
      const script = await request.get(href);
      expect(script.status(), href).toBe(200);
      return gzipSync(await script.body()).length;
    })
  );
  console.info(path, {preloads: hrefs.length, gzipBytes: sizes.reduce((total, size) => total + size, 0)});
  return {preloads: hrefs.length, gzipKb: sizes.reduce((total, size) => total + size, 0) / KB};
}

/** Each module a page's head preloads, and its entry script, once each. */
function readFirstLoadScripts(html: string): readonly string[] {
  const addresses = [...html.matchAll(TAG_PATTERN)].map(([, tag, attributeText]) => {
    const attributes = new Map(
      [...(attributeText ?? '').matchAll(ATTRIBUTE_PATTERN)].map(([, name, value]) => [name, value])
    );
    if (tag === 'link' && attributes.get('rel') === 'modulepreload') {
      return attributes.get('href');
    }
    if (tag === 'script' && attributes.get('type') === 'module') {
      return attributes.get('src');
    }
    return undefined;
  });
  return [...new Set(addresses.filter(address => address !== undefined))];
}
