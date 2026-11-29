/*
 * Notebooks have separate sandbox origins but share one site on the hosted domain. These localhost
 * hosts can fall into different cache partitions. A shared runtime files origin gives them stable
 * file URLs and one fetching frame, so notebook changes can reuse the Python and R downloads.
 */

import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {chromium, expect} from '@playwright/test';
import type {BrowserContext, Page} from '@playwright/test';
import {startTestAssetProxy} from '@typerionlabs/config/testAssetProxy';
import {checkIsTestAsset, createTestAssetCache} from '@typerionlabs/config/testAssets';

import {openNotebookText} from './page.fixture.ts';
import {RUNTIME_FILES_HOST, RUNTIME_FILES_ORIGIN, UNSET_APP_URL} from './runtimeFiles.fixture.ts';
import {test} from './test.fixture.ts';

/*
 * Types.
 */

type SharedOrigin = 'served' | 'blocked' | 'unset';

/*
 * Constants.
 */

/** Chrome splits its cache by frame site, and Playwright's Chromium only with this. */
const SPLIT_CACHE = '--enable-features=SplitCacheByNetworkIsolationKey';

const FRONT_MATTER = '---\ntyperion: 1\ntitle: Runtimes\n---\n\n';
const PYTHON_NOTEBOOK = `${FRONT_MATTER}\`\`\`python {#answer}\nanswer = 6 * 7\n\`\`\`\n`;
const R_NOTEBOOK = `${FRONT_MATTER}\`\`\`r {#answer}\nanswer <- 6 * 7\n\`\`\`\n`;

/** The runtimes' data files, which come from the shared origin, as their CDNs name them. */
const LISTED_FILE =
  /(pyodide\.asm\.wasm|python_stdlib\.zip|pyodide-lock\.json|R\.wasm|libRblas\.so|libRlapack\.so)$/;

/** What a cell's status says once its run succeeded, which a failed or unfinished run never says. */
const RAN = /^Ran in/;

/** A cell's first run on a cold runtime: webR and Pyodide download and start. */
const RUN_TIMEOUT_MS = 90_000;

/**
 * How much slower a revisit with the shared origin served may start than one with it blocked, and than
 * one with no origin set. Served and blocked, a revisit reads every file from the notebook's own Cache
 * Storage and never opens the hidden frame, so the first checks the two stay level. With no origin, a
 * revisit reads the CDNs' files from the browser's HTTP cache as every notebook does today, so the
 * second checks the feature costs a revisit no more than that.
 */
const REVISIT_BUDGET_MS = {python: 100, r: 50} as const;

const REVISITS = 3;

const LANGUAGE_NAMES = {python: 'Python', r: 'R'} as const;

const FALLBACK_WARNING = 'came from its CDN';

/*
 * Tests.
 */

test('a second notebook gets Python and R from the shared origin, downloading neither again', async ({
  baseURL
}) => {
  test.setTimeout(4 * RUN_TIMEOUT_MS);
  const {context, close} = await launchSplitCache(baseURL, 'served');
  try {
    const page = await context.newPage();
    await runNotebook(page, 'first.typerion.md', PYTHON_NOTEBOOK);
    await runNotebook(page, 'first-r.typerion.md', R_NOTEBOOK);

    const downloaded = recordDownloads(context);
    await runNotebook(page, 'second.typerion.md', PYTHON_NOTEBOOK);
    await runNotebook(page, 'second-r.typerion.md', R_NOTEBOOK);
    expect((await downloaded.read()).filter(url => LISTED_FILE.test(url))).toEqual([]);
  } finally {
    await close();
  }
});

test('Python and R get their files from the shared origin, with none from their CDNs', async ({page}) => {
  test.setTimeout(3 * RUN_TIMEOUT_MS);
  const warnings: string[] = [];
  page.on('console', message => {
    if (message.type() === 'warning') {
      warnings.push(message.text());
    }
  });
  const fromSharedOrigin: string[] = [];
  page.context().on('requestfinished', request => {
    if (request.url().startsWith(`${RUNTIME_FILES_ORIGIN}/`)) {
      fromSharedOrigin.push(request.url());
    }
  });
  await runNotebook(page, 'python.typerion.md', PYTHON_NOTEBOOK);
  await runNotebook(page, 'r.typerion.md', R_NOTEBOOK);
  expect(fromSharedOrigin.filter(url => LISTED_FILE.test(url)).length).toBeGreaterThan(0);
  expect(warnings.filter(text => text.includes(FALLBACK_WARNING))).toEqual([]);
});

test('Python and R run from their CDNs when the shared origin answers 404, with no page error', async ({
  page
}) => {
  test.setTimeout(3 * RUN_TIMEOUT_MS);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page
    .context()
    .route(`http://${RUNTIME_FILES_HOST}/**`, route => route.fulfill({status: 404, body: ''}));
  await runNotebook(page, 'python.typerion.md', PYTHON_NOTEBOOK);
  await runNotebook(page, 'r.typerion.md', R_NOTEBOOK);
  expect(errors).toEqual([]);
});

for (const [language, text] of [
  ['python', PYTHON_NOTEBOOK],
  ['r', R_NOTEBOOK]
] as const) {
  test(
    `${LANGUAGE_NAMES[language]} on a revisit with the shared origin starts within budget of one without`,
    {tag: '@timing'},
    async ({baseURL}) => {
      test.setTimeout(6 * (REVISITS + 1) * RUN_TIMEOUT_MS);
      const blocked = await timeRevisits(baseURL, text, 'blocked');
      const served = await timeRevisits(baseURL, text, 'served');
      const unset = await timeRevisits(UNSET_APP_URL, text, 'unset');
      console.log(
        `${LANGUAGE_NAMES[language]} revisit: blocked ${blocked} ms, served ${served} ms, unset ${unset} ms`
      );
      expect(served).toBeLessThanOrEqual(blocked + REVISIT_BUDGET_MS[language]);
      expect(served).toBeLessThanOrEqual(unset + REVISIT_BUDGET_MS[language]);
    }
  );
}

/*
 * Helpers.
 */

/**
 * A browser with a profile on disk, which keeps its cache, split by frame site as Chrome's is. Blocked,
 * the shared origin's host doesn't resolve, as a blocked one wouldn't, with no request interception to
 * slow everything else.
 */
async function launchSplitCache(
  baseURL: string | undefined,
  sharedOrigin: SharedOrigin
): Promise<{readonly context: BrowserContext; readonly close: () => Promise<void>}> {
  const unresolved =
    sharedOrigin === 'blocked' ? ['--host-resolver-rules=MAP runtime.localhost ~NOTFOUND'] : [];
  const profile = mkdtempSync(join(tmpdir(), 'runtime-files-'));
  const proxy = await startTestAssetProxy({
    cache: createTestAssetCache(),
    checkIsAsset: checkIsTestAsset
  }).catch(error => {
    rmSync(profile, {recursive: true, force: true});
    throw error;
  });
  const closeProxy = async (): Promise<void> => {
    try {
      await proxy.close();
    } finally {
      rmSync(profile, {recursive: true, force: true});
    }
  };
  try {
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      args: [
        SPLIT_CACHE,
        `--ignore-certificate-errors-spki-list=${proxy.certificateFingerprint}`,
        ...unresolved
      ],
      proxy: {server: proxy.server, bypass: 'localhost,.localhost,127.0.0.1,[::1]'},
      baseURL,
      locale: 'en-US'
    });
    return {
      context,
      async close() {
        try {
          await context.close();
        } finally {
          await closeProxy();
        }
      }
    };
  } catch (error) {
    await closeProxy();
    throw error;
  }
}

/** Opens `text` as a new draft, which gets a sandbox origin of its own, and waits for its cell to run. */
async function runNotebook(page: Page, name: string, text: string): Promise<void> {
  await openNotebookText(page, name, text);
  await expectRan(page);
}

async function expectRan(page: Page): Promise<void> {
  const cell = page.getByRole('article', {name: 'Cell answer', exact: true});
  await expect(cell.locator('header > [role="status"][title]')).toHaveAttribute('title', RAN, {
    timeout: RUN_TIMEOUT_MS
  });
}

/**
 * Every URL the context downloads from here on, leaving out what its cache answered, once each finished
 * request's sizes have been read.
 */
function recordDownloads(context: BrowserContext): {readonly read: () => Promise<readonly string[]>} {
  const sizing: Promise<string | undefined>[] = [];
  context.on('requestfinished', request => {
    sizing.push(
      request
        .sizes()
        .then(sizes => (sizes.responseBodySize > 0 ? request.url() : undefined))
        .catch(() => undefined)
    );
  });
  return {
    read: async () => (await Promise.all(sizing)).filter(url => url !== undefined)
  };
}

/**
 * The mean time, in a fresh browser, for a notebook's cell to run on a revisit, after a first visit
 * fills the caches: with the shared origin served, blocked, or unset on an app that has none.
 */
async function timeRevisits(
  baseURL: string | undefined,
  text: string,
  sharedOrigin: SharedOrigin
): Promise<number> {
  const {context, close} = await launchSplitCache(baseURL, sharedOrigin);
  try {
    const page = await context.newPage();
    await runNotebook(page, 'timing.typerion.md', text);
    const downloaded = recordDownloads(context);
    const notebookUrl = page.url();
    const times: number[] = [];
    while (times.length < REVISITS) {
      const started = Date.now();
      await page.goto(notebookUrl);
      await expectRan(page);
      times.push(Date.now() - started);
    }
    expect((await downloaded.read()).filter(url => LISTED_FILE.test(url))).toEqual([]);
    return Math.round(times.reduce((total, time) => total + time, 0) / times.length);
  } finally {
    await close();
  }
}
