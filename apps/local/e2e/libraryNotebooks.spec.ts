/*
 * Every library notebook finishes without a runtime error, except the R packages example's deliberate
 * Arrow error. Dependency requests use the shared machine cache. Fill it once, then run in strict mode
 * so a notebook check cannot depend on an upstream host staying available.
 *
 * Headless Firefox on a machine with no graphics card can't create a WebGL context, where Chromium
 * falls back to drawing in software. There, each three.js view fails with exactly three's context
 * error and every other cell still runs to the end, so a runner's hardware never flips the outcome.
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

/**
 * A named code cell's fence and source. A light read, since Node can't load the format package's
 * `#/` imports. A cell it misses still fails the test, with a message the test doesn't expect.
 */
const NAMED_CELL = /^```\w+ \{#([\w-]+)[^\n]*\n([\s\S]*?)\n```$/gm;

/** A cell that makes a three.js WebGL renderer, the one way a library notebook draws with WebGL. */
const WEBGL_RENDERER = /\bnew\s+(?:\w+\.)?WebGLRenderer\(/;

/** three's whole message when the browser gives it no WebGL context. */
const NO_WEBGL_ERROR = 'Error: THREE.WebGLRenderer: Error creating WebGL context.';

/** A line of Firefox's stack trace, such as `Ar@https://esm.sh/three.mjs:4217:24649`. */
const STACK_FRAME = /^[\w$.<>/]*@\S+:\d+:\d+$/;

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
  test(`the library's ${fileName} runs every cell to the end`, async ({page, browserName}) => {
    test.setTimeout(LANGUAGE_LOAD_MS + AROUND_RUN_MS);
    const failedRequests = watchFailedRequests(page);
    const notebook = await readFile(new URL(fileName, NOTEBOOKS));
    await gotoHydrated(page, '/');
    const noWebglCells = await readNoWebglCells(page, browserName, fileName, notebook.toString());
    await page
      .getByRole('main')
      .getByLabel('Open…', {exact: true})
      .setInputFiles({name: fileName, mimeType: 'text/markdown', buffer: notebook});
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
    expect(await readNoWebglOutcomes(page, statuses, noWebglCells)).toEqual(
      noWebglCells.map(cellName => `${cellName}: Failed. ${NO_WEBGL_ERROR}`)
    );
    const unfinished = statuses.filter(
      cell =>
        !cell.status.startsWith('Ran in') &&
        !/^\d+ notices?$/.test(cell.status) &&
        !(fileName === 'r-packages.typerion.md' && cell.name === 'columns') &&
        !noWebglCells.includes(cell.name)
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

/**
 * The cells to hold to the no-WebGL outcome: none where the browser draws with WebGL, or where it isn't
 * Firefox, which this suite runs on a machine with no graphics card.
 *
 * @sideEffect Prints the no-WebGL path when it's taken, so nobody reads it as full coverage.
 */
async function readNoWebglCells(
  page: Page,
  browserName: string,
  fileName: string,
  text: string
): Promise<readonly string[]> {
  if (browserName !== 'firefox' || (await probeHasWebgl(page))) {
    return [];
  }
  const cells = findWebglCells(text);
  if (cells.length > 0) {
    console.info(
      `Firefox here has no WebGL: asserting the no-WebGL outcome for ${cells.length} cells of ${fileName}: ${cells.join(', ')}.`
    );
  }
  return cells;
}

/** Each cell's status and message, without its stack trace, to compare with three's context error. */
async function readNoWebglOutcomes(
  page: Page,
  statuses: readonly {name: string; status: string}[],
  cellNames: readonly string[]
): Promise<readonly string[]> {
  return Promise.all(
    cellNames.map(async cellName => {
      await expect(page.getByTitle(`View of cell ${cellName}`, {exact: true})).toBeAttached();
      const status = statuses.find(cell => cell.name === cellName)?.status;
      const [message, ...stack] = (await readError(page, cellName)).split('\n');
      const others = stack.filter(line => !STACK_FRAME.test(line));
      return `${cellName}: ${status}. ${[message, ...others].join('\n')}`;
    })
  );
}

/** Whether this browser gives a page a WebGL context, as a notebook's renderer asks for one. */
async function probeHasWebgl(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) !== null;
  });
}

/** The cells whose source makes a WebGL renderer, read from the notebook itself so the set can't drift. */
function findWebglCells(text: string): readonly string[] {
  return [...text.matchAll(NAMED_CELL)]
    .filter(([, , source]) => WEBGL_RENDERER.test(source ?? ''))
    .map(([, cellName]) => cellName ?? '');
}

async function readError(page: Page, cellName: string): Promise<string> {
  const output = page.getByRole('region', {name: `Output of cell ${cellName}`}).locator('pre');
  return (await output.count()) === 0 ? 'It shows no error.' : (await output.first().innerText()).trim();
}
