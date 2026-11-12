import {readdir, readFile} from 'node:fs/promises';

import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';

/*
 * Constants.
 */

const NOTEBOOKS = new URL('../../../packages/library/src/notebooks/', import.meta.url);

const NOTEBOOK_FILE = /\.typerion\.md$/;

/** A status a cell shows only on its way to finishing. */
const UNSETTLED = new Set(['Not run', 'Running…', 'Still running']);

/** The browser's own words for a request that never got an answer. */
const NETWORK_FAILURE = /Failed to fetch|NetworkError|net::ERR_|Load failed|didn't send/i;

/** The stars article runs in about 5 s on a desktop. The rest is room for a slow first fetch. */
const RUN_MS = 60_000;

const TEST_MS = 120_000;

/*
 * Tests.
 */

for (const fileName of (await readdir(NOTEBOOKS)).filter(name => NOTEBOOK_FILE.test(name)).toSorted()) {
  test(`the library's ${fileName} runs every cell to the end`, async ({page}) => {
    test.setTimeout(TEST_MS);
    await gotoHydrated(page, '/');
    await page
      .getByLabel('Open notebook', {exact: true})
      .and(page.locator('input'))
      .setInputFiles({
        name: fileName,
        mimeType: 'text/markdown',
        buffer: await readFile(new URL(fileName, NOTEBOOKS))
      });

    // A draft runs as it opens. A page with no cells yet has settled nothing.
    await expect
      .poll(async () => readUnsettled(await readStatuses(page)), {
        timeout: RUN_MS,
        message: 'Every cell settles on its outcome.'
      })
      .toEqual([]);
    const unfinished = (await readStatuses(page)).filter(cell => !cell.status.startsWith('Ran in'));
    const reasons = await Promise.all(
      unfinished.map(async cell => `${cell.name}: ${cell.status}. ${await readError(page, cell.name)}`)
    );
    const network = reasons.filter(reason => NETWORK_FAILURE.test(reason));
    expect(network, 'A request failed, so this says nothing about the notebook.').toEqual([]);
    expect(reasons).toEqual([]);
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
