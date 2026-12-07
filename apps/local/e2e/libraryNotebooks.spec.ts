/*
 * Every library notebook finishes without a runtime error, except the R packages example's deliberate
 * Arrow error. Dependency requests use the shared machine cache. Fill it once, then run in strict mode
 * so a notebook check cannot depend on an upstream host staying available.
 */

import {readdir, readFile} from 'node:fs/promises';

import type {Page} from '@playwright/test';
import {replayLibraryFeeds} from '@typerionlabs/library/replays';

import {gotoHydrated, LANGUAGE_LOAD_MS, waitForRuntimeIdle} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const NOTEBOOKS = new URL('../../../packages/library/src/notebooks/', import.meta.url);

const NOTEBOOK_FILE = /\.typerion\.md$/;

/** A status a cell shows only on its way to finishing. */
const UNSETTLED = new Set(['Not run', 'Queued', 'Running…', 'Still running']);

/** The browser's own words for a request that never got an answer. */
const NETWORK_FAILURE = /Failed to fetch|NetworkError|net::ERR_|Load failed|didn't send/i;

const HTTP_ERROR = 400;

const NETWORK_MESSAGE = 'A request failed, so this says nothing about the notebook.';

/** Opening the notebook and reading its cells, around the run. */
const AROUND_RUN_MS = 60_000;

/*
 * Tests.
 */

// Each test opens its own page and shares no state, so a CI shard can take any of them.
test.describe.configure({mode: 'parallel'});

// An article that reads a live feed reads the answer its record was made from, never the network.
test.beforeEach(({page}) => replayLibraryFeeds(page));

for (const fileName of (await readdir(NOTEBOOKS)).filter(name => NOTEBOOK_FILE.test(name)).toSorted()) {
  test(`the library's ${fileName} runs every cell to the end`, async ({page}) => {
    test.setTimeout(LANGUAGE_LOAD_MS + AROUND_RUN_MS);
    const failedRequests = watchFailedRequests(page);
    await gotoHydrated(page, '/');
    await page
      .getByRole('main')
      .getByLabel('Open…', {exact: true})
      .setInputFiles({
        name: fileName,
        mimeType: 'text/markdown',
        buffer: await readFile(new URL(fileName, NOTEBOOKS))
      });
    if (fileName === 'files.typerion.md') {
      await page
        .getByRole('article', {name: 'Cell words', exact: true})
        .locator('input[type="file"]')
        .setInputFiles({
          name: 'notes.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('Rain rain sunshine')
        });
    }

    // A draft runs as it opens. A page with no cells yet has settled nothing.
    const unsettled = await expect
      .poll(async () => readUnsettled(await readStatuses(page)), {
        timeout: LANGUAGE_LOAD_MS,
        message: 'Every cell settles on its outcome.'
      })
      .toEqual([])
      .then(
        () => undefined,
        (error: unknown) => error
      );
    // A notebook that can't load what it imports never starts its run, so its cells only wait.
    if (unsettled !== undefined && failedRequests.length > 0) {
      throw new Error(`${NETWORK_MESSAGE}\n${failedRequests.join('\n')}`, {cause: unsettled});
    }
    if (unsettled !== undefined) {
      throw unsettled;
    }
    await waitForRuntimeIdle(page);
    const statuses = await readStatuses(page);
    if (fileName === 'r-packages.typerion.md') {
      expect(statuses.find(cell => cell.name === 'columns')?.status).toBe('Failed');
      expect(await readError(page, 'columns')).toContain('arrow');
    }
    const unfinished = statuses.filter(
      cell =>
        !cell.status.startsWith('Ran in') &&
        !/^\d+ notices?$/.test(cell.status) &&
        !(fileName === 'r-packages.typerion.md' && cell.name === 'columns')
    );
    const reasons = await Promise.all(
      unfinished.map(async cell => `${cell.name}: ${cell.status}. ${await readError(page, cell.name)}`)
    );
    const network = reasons.filter(reason => NETWORK_FAILURE.test(reason));
    expect(network.length === 0 ? [] : [...network, ...failedRequests], NETWORK_MESSAGE).toEqual([]);
    expect(reasons).toEqual([]);
    if (fileName === 'charts.typerion.md') {
      await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
    }
  });
}

/*
 * Helpers.
 */

/** Each cell that runs, and its status. Prose with nothing to work out never runs, so it has no Run. */
async function readStatuses(page: Page): Promise<readonly {name: string; status: string}[]> {
  const cells = await page.getByRole('article', {name: /^Cell /}).all();
  const read = await Promise.all(
    cells.map(async cell => {
      const name = ((await cell.getAttribute('aria-label')) ?? '').replace(/^Cell /, '');
      const runs = (await cell.getByRole('button', {name: `Run cell ${name}`, exact: true}).count()) > 0;
      const status = (await cell.getByRole('status').first().getAttribute('title')) ?? '';
      return runs ? [{name, status}] : [];
    })
  );
  return read.flat();
}

/** Each request that failed or was answered with an error, as its URL and why, as the page makes it. */
function watchFailedRequests(page: Page): readonly string[] {
  const failed: string[] = [];
  page.context().on('requestfailed', request => {
    failed.push(`${request.url()}: ${request.failure()?.errorText ?? 'failed'}`);
  });
  page.context().on('response', response => {
    if (response.status() >= HTTP_ERROR) {
      failed.push(`${response.url()}: ${response.status()}`);
    }
  });
  return failed;
}

function readUnsettled(cells: readonly {name: string; status: string}[]): readonly string[] {
  if (cells.length === 0) {
    return ['No cell has drawn yet.'];
  }
  return cells.filter(cell => UNSETTLED.has(cell.status)).map(cell => `${cell.name}: ${cell.status}`);
}

async function readError(page: Page, cellName: string): Promise<string> {
  const output = page.getByRole('region', {name: `Output of cell ${cellName}`}).locator('pre');
  return (await output.count()) === 0 ? 'It shows no error.' : (await output.first().innerText()).trim();
}
