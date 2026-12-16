import type {Cell} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {
  adoptCarriedInputs,
  adoptRewrittenSources,
  prepareResultInputs,
  readResultSources,
  trackResultSources
} from '#/resultFreshness.ts';
import {moveRunCellName} from '#/runCellIdentity.ts';
import {applyRuntimeMessage, IDLE_RUN, NO_RUN} from '#/runStates.ts';
import type {NotebookRun} from '#/runStates.ts';

/*
 * Constants.
 */

const CELLS = [
  makeCell('a', 'export const a = 1;'),
  makeCell('b', 'import {a} from "cell:a"; export const b = a * 2;'),
  makeCell('c', 'import {b} from "cell:b"; export const c = b + 1;'),
  makeCell('apart', 'export const apart = 1;')
];

/*
 * Tests.
 */

test('an edit marks its own result and transitive readers, but not an independent result', async () => {
  const first = finishAll(await prepare(CELLS, NO_RUN, 0), 0);
  const changed = trackResultSources(first, [makeCell('a', 'export const a = 2;'), ...CELLS.slice(1)]);
  expect(changed.cells.get('a')?.outdated).toBe('code');
  expect(changed.cells.get('b')?.outdated).toEqual([{name: 'a', kind: 'changed'}]);
  expect(changed.cells.get('c')?.outdated).toEqual([{name: 'a', kind: 'changed'}]);
  expect(changed.cells.get('apart')?.outdated).toBeUndefined();
  expect(trackResultSources(changed, CELLS).cells.get('c')?.outdated).toBeUndefined();
});

test('a carried result is marked by edits to its own code and its inputs, as a run result is', async () => {
  const carried: NotebookRun = {
    ...NO_RUN,
    cells: new Map(CELLS.map(cell => [cell.name, {...IDLE_RUN, status: 'finished', hasRecordedResult: true}]))
  };
  const inputs = await prepareResultInputs(
    CELLS.map(cell => ({name: cell.name, javascript: cell.source})),
    CELLS
  );
  const adopted = adoptCarriedInputs(carried, inputs, readResultSources(CELLS));
  expect([...adopted.cells.values()].map(cell => cell.outdated)).toEqual([
    undefined,
    undefined,
    undefined,
    undefined
  ]);
  const edited = trackResultSources(adopted, [makeCell('a', 'export const a = 2;'), ...CELLS.slice(1)]);
  expect(edited.cells.get('a')?.outdated).toBe('code');
  expect(edited.cells.get('c')?.outdated).toEqual([{name: 'a', kind: 'changed'}]);
  expect(edited.cells.get('apart')?.outdated).toBeUndefined();
});

test('a carried result made from code edited before the run starts is marked at once', async () => {
  const carried: NotebookRun = {
    ...NO_RUN,
    cells: new Map([['a', {...IDLE_RUN, status: 'finished', hasRecordedResult: true}]])
  };
  const edited = [makeCell('a', 'export const a = 2;'), ...CELLS.slice(1)];
  const inputs = await prepareResultInputs(
    edited.map(cell => ({name: cell.name, javascript: cell.source})),
    edited
  );
  expect(adoptCarriedInputs(carried, inputs, readResultSources(CELLS)).cells.get('a')?.outdated).toBe('code');
});

test('deleting an input marks readers using the imports of the result still on screen', async () => {
  const first = finishAll(await prepare(CELLS, NO_RUN, 0), 0);
  const deleted = trackResultSources(first, CELLS.slice(1));
  expect(deleted.cells.get('b')?.outdated).toEqual([{name: 'a', kind: 'removed'}]);
  expect(deleted.cells.get('c')?.outdated).toEqual([{name: 'a', kind: 'removed'}]);
});

test('a data type edit invalidates readers even when the CSV text is unchanged', async () => {
  const data: Cell = {
    ...makeCell('a', 'a\n1'),
    language: 'data',
    key: undefined,
    set: [],
    types: [{name: 'a', type: 'number'}]
  };
  const cells = [data, ...CELLS.slice(1)];
  const first = finishAll(await prepare(cells, NO_RUN, 0), 0);
  const changed = trackResultSources(first, [
    {...data, types: [{name: 'a', type: 'text'}]},
    ...CELLS.slice(1)
  ]);
  expect(changed.cells.get('b')?.outdated).toEqual([{name: 'a', kind: 'changed'}]);
  expect(changed.cells.get('c')?.outdated).toEqual([{name: 'a', kind: 'changed'}]);
});

test('a good run clears covered changes but cannot clear an edit made during its check or run', async () => {
  const first = finishAll(await prepare(CELLS, NO_RUN, 0), 0);
  const changed = [makeCell('a', 'export const a = 2;'), ...CELLS.slice(1)];
  const admitted = await prepare(changed, trackResultSources(first, changed), 1);
  const newer = trackResultSources(admitted, [makeCell('a', 'export const a = 3;'), ...CELLS.slice(1)]);
  const oldAnswer = finishAll(newer, 1);
  expect(oldAnswer.cells.get('c')?.outdated).toEqual([{name: 'a', kind: 'changed'}]);
  const latest = [makeCell('a', 'export const a = 3;'), ...CELLS.slice(1)];
  const current = finishAll(await prepare(latest, oldAnswer, 2), 2);
  expect(current.cells.get('a')?.outdated).toBeUndefined();
  expect(current.cells.get('c')?.outdated).toBeUndefined();
});

test('a rename keeps its own result current, and marks only readers whose import was rewritten', async () => {
  const first = finishAll(await prepare(CELLS, NO_RUN, 0), 0);
  const leaf = trackResultSources(moveRunCellName(first, 'c', 'summary', 'rekeyed'), [
    ...CELLS.slice(0, 2),
    makeCell('summary', CELLS[2]!.source),
    CELLS[3]!
  ]);
  expect(leaf.cells.get('summary')?.outdated).toBeUndefined();

  const rewritten = makeCell('b', 'import {a} from "cell:alpha"; export const b = a * 2;');
  const exporter = trackResultSources(moveRunCellName(first, 'a', 'alpha', 'rekeyed'), [
    makeCell('alpha', CELLS[0]!.source),
    rewritten,
    ...CELLS.slice(2)
  ]);
  expect(exporter.cells.get('alpha')?.outdated).toBeUndefined();
  expect(exporter.cells.get('b')?.outdated).toBe('code');
  expect(exporter.cells.get('apart')?.outdated).toBeUndefined();
});

test('a reader whose reference a rename rewrote keeps its result, and an edit after still marks it', async () => {
  const first = finishAll(await prepare(CELLS, NO_RUN, 0), 0);
  const renamed = [
    makeCell('alpha', CELLS[0]!.source),
    makeCell('b', 'import {a} from "cell:alpha"; export const b = a * 2;'),
    ...CELLS.slice(2)
  ];
  const kept = adoptRewrittenSources(moveRunCellName(first, 'a', 'alpha', 'rekeyed'), renamed, ['b']);
  for (const name of ['alpha', 'b', 'c']) {
    expect(kept.cells.get(name)?.outdated).toBeUndefined();
  }
  const edited = trackResultSources(kept, [
    renamed[0]!,
    makeCell('b', 'import {a} from "cell:alpha"; export const b = a * 3;'),
    ...CELLS.slice(2)
  ]);
  expect(edited.cells.get('b')?.outdated).toBe('code');
  expect(edited.cells.get('c')?.outdated).toEqual([{name: 'b', kind: 'changed'}]);

  // A rerun the runtime made before it took the new names still answers with the inputs of its run.
  const late = applyRuntimeMessage(kept, {
    channel: 'typerion-runtime',
    type: 'cell-finished',
    runId: 0,
    name: 'c',
    durationMs: 1,
    exports: [],
    controls: []
  });
  expect(late.cells.get('c')?.outdated).toBeUndefined();
});

test('counts changed inputs once in notebook order through shared and changed intermediates', async () => {
  const cells = [
    ...CELLS,
    makeCell('reader', 'import {a} from "cell:a"; import {b} from "cell:b"; import {c} from "cell:c";')
  ];
  const inputs = await prepareResultInputs(
    cells.map(cell => ({name: cell.name, javascript: cell.source})),
    cells
  );
  const changed = new Map(inputs.sources);
  for (const name of ['a', 'b', 'c']) {
    changed.set(name, 'new source');
  }
  expect(inputs.describeChanged('reader', inputs, changed)).toEqual([
    {name: 'a', kind: 'changed'},
    {name: 'b', kind: 'changed'},
    {name: 'c', kind: 'changed'}
  ]);
  changed.delete('a');
  expect(inputs.describeChanged('reader', inputs, changed)).toEqual([
    {name: 'a', kind: 'removed'},
    {name: 'b', kind: 'changed'},
    {name: 'c', kind: 'changed'}
  ]);
});

test('a rerun of the code it last ran leaves its result outdated by an edit, and a run of the edit does not', async () => {
  const first = finishAll(await prepare(CELLS, NO_RUN, 0), 0);
  const edited = trackResultSources(first, [makeCell('a', 'export const a = 2;'), ...CELLS.slice(1)]);
  const rerun = startCell(edited, 0, 'a');
  expect(rerun.cells.get('a')?.runningOutdated).toBe('code');

  const changed = [makeCell('a', 'export const a = 2;'), ...CELLS.slice(1)];
  const fresh = startCell(await prepare(changed, edited, 1), 1, 'a');
  expect(fresh.cells.get('a')?.runningOutdated).toBeUndefined();
  const editedDuringRun = trackResultSources(fresh, [
    makeCell('a', 'export const a = 3;'),
    ...CELLS.slice(1)
  ]);
  expect(editedDuringRun.cells.get('a')?.runningOutdated).toBe('code');
});

/*
 * Helpers.
 */

function makeCell(name: string, source: string): Cell {
  return {name, language: 'ts', source, shell: undefined, read: undefined, classes: [], attributes: []};
}

async function prepare(cells: readonly Cell[], run: NotebookRun, runId: number): Promise<NotebookRun> {
  const tracked = trackResultSources(run, cells);
  const inputs = await prepareResultInputs(
    cells.map(cell => ({name: cell.name, javascript: cell.source})),
    cells
  );
  return {...tracked, resultInputsByRun: new Map(tracked.resultInputsByRun).set(runId, inputs)};
}

function finishAll(run: NotebookRun, runId: number): NotebookRun {
  return CELLS.reduce(
    (current, cell) =>
      applyRuntimeMessage(current, {
        channel: 'typerion-runtime',
        type: 'cell-finished',
        runId,
        name: cell.name,
        durationMs: 1,
        exports: [{name: cell.name, preview: '2'}],
        controls: []
      }),
    run
  );
}

function startCell(run: NotebookRun, runId: number, name: string): NotebookRun {
  return applyRuntimeMessage(run, {channel: 'typerion-runtime', type: 'cell-started', runId, name});
}
