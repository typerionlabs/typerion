import type {Cell} from '@typerionlabs/format';
import type {RecordedCellSnapshot} from '@typerionlabs/runtime/recording';
import {expect, test} from 'vitest';

import {
  computeCarriedRun,
  keepCarriedResults,
  loadCarriedResults,
  NOT_CARRIED
} from '#/lib/carriedResults.ts';
import type {CarriedResults} from '#/lib/carriedResults.ts';

/*
 * Constants.
 */

const FIGURE_HASH = 'a'.repeat(64);
const PICTURE_HASH = 'b'.repeat(64);
const MISSING_HASH = 'c'.repeat(64);
const FIGURE_FILE = '{"kind":"svg"}';
const PICTURE_URL = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;
const NO_TEXT = {templates: new Map()};

const CELLS: readonly Cell[] = [
  makeCell('chart', 'export const chart = draw();'),
  makeCell('total', 'export const total = 2;'),
  makeCell('lost', 'export const lost = draw();')
];

/*
 * Tests.
 */

test('a copy reopens on the results, figure files and pictures its record carried', async () => {
  const notebookId = crypto.randomUUID();
  await keepCarriedResults({
    notebookId,
    cells: CELLS,
    record: {
      cells: [
        ['chart', makeFigure(FIGURE_HASH, PICTURE_HASH)],
        ['total', makeFinished(undefined)],
        ['lost', makeFigure(MISSING_HASH, undefined)]
      ]
    },
    readFigure: hash => Promise.resolve(hash === FIGURE_HASH ? FIGURE_FILE : undefined),
    pictureURL: hash => (hash === PICTURE_HASH ? PICTURE_URL : undefined)
  });
  const carried = requireCarried(await loadCarriedResults(notebookId));
  expect(await carried.readFigure(FIGURE_HASH)).toBe(FIGURE_FILE);
  expect(carried.pictureURL(PICTURE_HASH)).toMatch(/^blob:/);
  const {run} = computeCarriedRun(carried, CELLS, NO_TEXT);
  expect(run?.cells.get('total')).toMatchObject({hasRecordedResult: true, exports: [{name: 'total'}]});
  expect(run?.cells.get('chart')?.display).toMatchObject({kind: 'figure', hash: FIGURE_HASH});
  // A cell whose figure file can't be had runs before it shows anything.
  expect(run?.cells.has('lost')).toBe(false);
});

test('a copy whose code changed since it was made shows none of its carried results', async () => {
  const notebookId = crypto.randomUUID();
  await keepCarriedResults({
    notebookId,
    cells: CELLS,
    record: {cells: [['total', makeFinished(undefined)]]},
    readFigure: undefined,
    pictureURL: undefined
  });
  const carried = requireCarried(await loadCarriedResults(notebookId));
  expect(computeCarriedRun(carried, CELLS, NO_TEXT).run).toBeDefined();
  const edited = CELLS.map(cell =>
    cell.name === 'chart' ? {...cell, source: 'export const chart = 1;'} : cell
  );
  expect(computeCarriedRun(carried, edited, NO_TEXT)).toBe(NOT_CARRIED);
  expect(computeCarriedRun(carried, CELLS.slice(1), NO_TEXT)).toBe(NOT_CARRIED);
});

test('a notebook nothing was carried for reads none', async () => {
  expect(await loadCarriedResults(crypto.randomUUID())).toBe('none');
});

/*
 * Helpers.
 */

function makeCell(name: string, source: string): Cell {
  return {name, language: 'ts', source, shell: undefined, read: undefined, classes: [], attributes: []};
}

function makeFinished(display: Extract<RecordedCellSnapshot, {status: 'finished'}>['display']) {
  return {
    status: 'finished',
    logs: [],
    omittedLogs: 0,
    exports: [{name: 'total', preview: '2'}],
    controls: [],
    display
  } satisfies RecordedCellSnapshot;
}

function makeFigure(hash: string, pictureHash: string | undefined): RecordedCellSnapshot {
  const image = pictureHash === undefined ? undefined : {hash: pictureHash, description: 'A line.'};
  return makeFinished({kind: 'figure', hash, image});
}

function requireCarried(carried: CarriedResults | 'none'): CarriedResults {
  if (carried === 'none') {
    throw new Error('The copy carried no results.');
  }
  return carried;
}
