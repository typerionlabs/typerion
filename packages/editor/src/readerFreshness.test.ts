import type {ControlDescriptor, RunCell} from '@typerionlabs/runtime';
import {expect, test} from 'vitest';

import {computeInputGraph, markChangedInputs, trackChangedInputs} from '#/readerFreshness.ts';
import {applyRuntimeMessage, IDLE_RUN, NO_RUN, pickTableRows, sendControlValue} from '#/runStates.ts';
import type {CellRun, NotebookRun} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';

/*
 * Constants.
 */

const POURED: ControlDescriptor = {
  kind: 'slider',
  id: 0,
  label: 'Poured at',
  min: 70,
  max: 95,
  step: 1,
  value: 90,
  defaultValue: 90,
  unit: undefined,
  scale: 'linear',
  isReversed: false
};

const ROOM: ControlDescriptor = {
  ...POURED,
  id: 1,
  label: 'Room',
  min: 10,
  max: 30,
  value: 21,
  defaultValue: 21
};

const CLOCK: ControlDescriptor = {kind: 'play', id: 0, label: 'Clock', isPlaying: false};

/** A TypeScript input, a Python cell reading it, a SQL cell reading the Python one, and one apart. */
const CELLS: readonly RunCell[] = [
  {name: 'coffee', javascript: 'export const poured = 1;'},
  {name: 'cup', language: 'python', source: 'from cell.coffee import poured\nminutes = poured'},
  {name: 'bands', language: 'sql', javascript: 'import {minutes} from "cell:cup"; export const rows = [];'},
  {name: 'apart', language: 'python', source: 'answer = 42'}
];

const RECORDED = makeRecordedRun({coffee: [POURED, ROOM], cup: [], bands: [], apart: []});

const GRAPH = await computeInputGraph(CELLS);

const NO_PLAYS: ReadonlySet<string> = new Set();

/*
 * Tests.
 */

test('a recorded page whose inputs no reader moved keeps every recorded result unmarked', async () => {
  expect(markChangedInputs(RECORDED, RECORDED, GRAPH, NO_PLAYS)).toBe(RECORDED);
});

test('a moved input marks every recorded result downstream through a chain, and nothing apart', async () => {
  const moved = markChangedInputs(sendControlValue(RECORDED, 'coffee', 0, 80), RECORDED, GRAPH, NO_PLAYS);
  const coffee = [{name: 'coffee', kind: 'changed'}];
  expect(moved.cells.get('cup')?.outdated).toEqual(coffee);
  expect(moved.cells.get('bands')?.outdated).toEqual(coffee);
  expect(moved.cells.get('apart')?.outdated).toBeUndefined();
});

test('an input moved back to its recorded value leaves the recorded result current', async () => {
  const away = markChangedInputs(sendControlValue(RECORDED, 'coffee', 0, 80), RECORDED, GRAPH, NO_PLAYS);
  const back = markChangedInputs(sendControlValue(away, 'coffee', 0, 90), RECORDED, GRAPH, NO_PLAYS);
  expect(back.cells.get('cup')?.outdated).toBeUndefined();
  expect(back.cells.get('bands')?.outdated).toBeUndefined();
});

test('moves in several input cells name each, in notebook order', async () => {
  const cells: readonly RunCell[] = [
    ...CELLS,
    {name: 'both', language: 'python', source: 'from cell.coffee import poured\nfrom cell.mug import rate'},
    {name: 'mug', javascript: 'export const rate = 1;'}
  ];
  const recorded = makeRecordedRun({
    coffee: [POURED],
    cup: [],
    bands: [],
    apart: [],
    both: [],
    mug: [POURED]
  });
  const run = sendControlValue(sendControlValue(recorded, 'mug', 0, 75), 'coffee', 0, 80);
  expect(
    markChangedInputs(run, recorded, await computeInputGraph(cells), NO_PLAYS).cells.get('both')?.outdated
  ).toEqual([
    {name: 'coffee', kind: 'changed'},
    {name: 'mug', kind: 'changed'}
  ]);
});

test('a live result replaces the mark, while a recorded result below it stays marked', async () => {
  const moved = markChangedInputs(sendControlValue(RECORDED, 'coffee', 0, 80), RECORDED, GRAPH, NO_PLAYS);
  const finished = applyRuntimeMessage(moved, {
    channel: 'typerion-runtime',
    type: 'cell-finished',
    runId: 0,
    name: 'cup',
    durationMs: 1,
    exports: [{name: 'minutes', preview: '9'}],
    controls: []
  });
  const marked = markChangedInputs(finished, RECORDED, GRAPH, NO_PLAYS);
  expect(marked.cells.get('cup')?.outdated).toBeUndefined();
  expect(marked.cells.get('bands')?.outdated).toEqual([{name: 'coffee', kind: 'changed'}]);
});

test('picked rows mark the results that read the table they were picked from, not the table', async () => {
  const picked = pickTableRows(RECORDED, 'cup', ['row-1'], 1);
  const marked = markChangedInputs(picked, RECORDED, GRAPH, NO_PLAYS);
  expect(marked.cells.get('cup')?.outdated).toBeUndefined();
  expect(marked.cells.get('bands')?.outdated).toEqual([{name: 'cup', kind: 'changed'}]);
  const cleared = markChangedInputs(pickTableRows(marked, 'cup', [], 2), RECORDED, GRAPH, NO_PLAYS);
  expect(cleared.cells.get('bands')?.outdated).toBeUndefined();
});

test('a clock marks retained results for replacement without calling it an input edit, even after pause', async () => {
  const recorded = makeRecordedRun({coffee: [CLOCK], cup: [], bands: [], apart: []});
  const store = createRunStore(recorded);
  const stop = await trackChangedInputs(store, CELLS, recorded);
  store.update(run => sendControlValue(run, 'coffee', 0, {isPlaying: true}));
  expect(store.read().cells.get('coffee')?.outdated).toEqual([{name: 'coffee', kind: 'clock'}]);
  expect(store.read().cells.get('cup')?.outdated).toEqual([{name: 'coffee', kind: 'clock'}]);
  expect(store.read().cells.get('apart')?.outdated).toBeUndefined();
  store.update(run => sendControlValue(run, 'coffee', 0, {isPlaying: false}));
  expect(store.read().cells.get('cup')?.outdated).toEqual([{name: 'coffee', kind: 'clock'}]);
  stop();
});

test('a moved slider takes precedence over a played clock in the same input cell', async () => {
  const recorded = makeRecordedRun({coffee: [CLOCK, ROOM], cup: [], bands: [], apart: []});
  const store = createRunStore(recorded);
  const stop = await trackChangedInputs(store, CELLS, recorded);
  store.update(run => sendControlValue(run, 'coffee', 0, {isPlaying: true}));
  store.update(run => sendControlValue(run, 'coffee', 1, 25));
  expect(store.read().cells.get('cup')?.outdated).toEqual([{name: 'coffee', kind: 'changed'}]);
  store.update(run => sendControlValue(run, 'coffee', 1, ROOM.value));
  expect(store.read().cells.get('cup')?.outdated).toEqual([{name: 'coffee', kind: 'clock'}]);
  stop();
});

/*
 * Helpers.
 */

/** A recorded run in which each named cell finished with the given controls. */
function makeRecordedRun(
  controlsByCell: Readonly<Record<string, readonly ControlDescriptor[]>>
): NotebookRun {
  const cells = new Map<string, CellRun>(
    Object.entries(controlsByCell).map(([name, controls]) => [
      name,
      {...IDLE_RUN, status: 'finished', hasRecordedResult: true, controls}
    ])
  );
  return {...NO_RUN, cells};
}
