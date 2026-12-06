import {gzipSync} from 'node:zlib';

import type {APIRequestContext} from '@playwright/test';

import {gotoHydrated, LANGUAGE_LOAD_MS, waitForRuntimeIdle} from './page.fixture.ts';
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

const LUA_ASSET = /(?:^|[/_-])(?:lua|luaparse|emmylua|wasmoon)(?:[/_.-]|$)/i;
const TYPESCRIPT_ONLY = `---
typerion: 1
title: TypeScript loading boundary
---

\`\`\`ts {#entry read="code output"}
export const answer = 42;
console.log('TypeScript ready', answer);
\`\`\`
`;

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

test('a TypeScript-only editor loads no Lua parser, analyzer or runtime', async ({page}) => {
  const luaRequests = new Set<string>();
  page.on('request', request => {
    const address = new URL(request.url());
    if (LUA_ASSET.test(address.pathname)) {
      luaRequests.add(address.href);
    }
  });
  await gotoHydrated(page, '/');
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({
      name: 'typescript-boundary.typerion.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(TYPESCRIPT_ONLY)
    });
  await expect(
    page.getByRole('article', {name: 'Cell entry', exact: true}).locator('header > [role="status"]')
  ).toHaveAttribute('title', /^Ran in/, {timeout: LANGUAGE_LOAD_MS});
  await waitForRuntimeIdle(page);
  expect([...luaRequests]).toEqual([]);
});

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
