/*
 * A recorder drives a library page as a host's recorder would: the page runs every cell, and the record
 * that comes back holds each cell's first result and each frame's height at any width.
 */

import type {Page} from '@playwright/test';
import {preparePageRecording, recordPage} from '@typerionlabs/run/record';

import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type Sizing = readonly {readonly fromWidth: number; readonly height: number; readonly slope: number}[];

/*
 * Constants.
 */

/** The stars' cells run in TypeScript alone, so the time is its three views' sweeps. */
const RUN_MS = 60_000;
const RECORD_MS = 240_000;

/** Data cells' TypeScript, Python and R cells each run small, so its time is its one figure's sweep. */
const VALUES_RUN_MS = 30_000;
const VALUES_RECORD_MS = 30_000;

/** A frame rounds its height up to a whole pixel, and a fit passes within a quarter pixel. */
const HEIGHT_SLACK_PX = 1;

const DISPLAY_PAGE = /\/display\.html(?:\?|$)/;

/*
 * Tests.
 */

test('a recorded library page answers every cell’s first result and each view’s height at its width', async ({
  page
}) => {
  test.setTimeout(RUN_MS + RECORD_MS);
  await preparePageRecording(page);
  await page.goto('/examples/stars');

  const {manifest, assets} = await recordPage(page, {runTimeoutMs: RUN_MS});

  const cells = new Map(manifest.cells);
  const compared = cells.get('compared');
  expect(compared).toMatchObject({status: 'finished', display: {kind: 'table', whole: expect.any(String)}});
  expect([...cells.values()].filter(cell => cell.status !== 'finished')).toEqual([]);
  // Each table is kept whole, as the only files the record names.
  const wholes = [...cells.values()].flatMap(cell =>
    cell.status === 'finished' && cell.display?.kind === 'table' ? [cell.display.whole] : []
  );
  expect(assets.map(([hash]) => hash).toSorted()).toEqual([...new Set(wholes)].toSorted());
  for (const name of ['glow', 'diagram', 'sky']) {
    const sizing = cells.get(name)?.sizing?.view;
    const frame = await readFrameBox(page, `View of cell ${name}`);
    expect(Math.abs(readHeight(sizing, frame.width) - frame.height), name).toBeLessThanOrEqual(
      HEIGHT_SLACK_PX
    );
  }
});

test('a recorded page with value rows that open and a figure answers both', async ({page}) => {
  test.setTimeout(VALUES_RUN_MS + VALUES_RECORD_MS);
  await preparePageRecording(page);
  await page.goto('/examples/data-cells');

  const {manifest, stuck, unsized} = await recordPage(page, {runTimeoutMs: VALUES_RUN_MS});

  expect({stuck, unsized}).toEqual({stuck: [], unsized: []});
  const cells = new Map(manifest.cells);
  expect(cells.get('lookups')).toMatchObject({
    status: 'finished',
    exports: expect.arrayContaining([expect.objectContaining({name: 'ringed', isExpandable: true})])
  });
  expect(cells.get('moons')).toMatchObject({
    status: 'finished',
    display: {kind: 'figure'},
    sizing: {display: expect.any(Array)}
  });
});

test('a recording names an undrawn figure even when Python and its consumers finish', async ({page}) => {
  test.setTimeout(RUN_MS + VALUES_RECORD_MS);
  await preparePageRecording(page);
  await page.route(DISPLAY_PAGE, route => route.abort());
  await page.goto('/examples/python-packages');
  const {manifest} = await recordPage(page, {runTimeoutMs: RUN_MS});
  const cells = new Map(manifest.cells);
  expect(cells.get('months')).toMatchObject({status: 'failed'});
  expect(cells.get('summary')).toMatchObject({status: 'finished'});
  await expect(
    page.locator('[data-display-cell="months"][role="alert"][data-display-state="failed"]')
  ).toBeVisible({timeout: VALUES_RECORD_MS});
});

/*
 * Helpers.
 */

async function readFrameBox(page: Page, title: string): Promise<{width: number; height: number}> {
  const frame = page.locator(`iframe[title="${title}"]`);
  await frame.scrollIntoViewIfNeeded();
  const box = await frame.boundingBox();
  if (box === null) {
    throw new Error(`${title} has no box.`);
  }
  return box;
}

/** A sizing's height at `width`, rounded up to a whole pixel as the page's styles round it. */
function readHeight(sizing: Sizing | undefined, width: number): number {
  const piece = sizing?.findLast((candidate, index) => index === 0 || candidate.fromWidth <= width);
  if (piece === undefined) {
    throw new Error('The cell recorded no sizing.');
  }
  return Math.ceil(piece.height + piece.slope * (width - piece.fromWidth));
}
