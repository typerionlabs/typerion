import type {RuntimeMessage} from '@typerionlabs/runtime';
import {expect, test, vi} from 'vitest';

import {prepareRunSignatures, prepareRunSources} from '#/readerProgram.ts';
import {moveRunCellName, removeRunCell} from '#/runCellIdentity.ts';
import {applyRuntimeMessage, readCellTurn, readPlannedSignatures, sendControlValue} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';

/*
 * Tests.
 */

test('rename moves output and pending controls without mutating the previous run or another cell', () => {
  const store = createRunStore();
  store.update(run =>
    prepareRunSignatures(
      run,
      1,
      new Map([
        ['old', 'a'],
        ['old-reader', 'b']
      ]),
      ['old', 'old-reader']
    )
  );
  store.update(run => applyRuntimeMessage(run, finished('old')));
  store.update(run => applyRuntimeMessage(run, finished('old-reader')));
  store.update(run => sendControlValue(run, 'old', 0, {isPlaying: true}));
  store.update(run => sendControlValue(run, 'old-reader', 0, {isPlaying: true}));
  const before = store.read();
  const onChange = vi.fn();
  store.subscribe(onChange);

  store.update(run => moveRunCellName(run, 'old', 'renamed', 'retired'));

  const after = store.read();
  expect(after.cells.has('old')).toBe(false);
  expect(after.cells.get('renamed')).toEqual({...before.cells.get('old'), viewIdentity: 1});
  expect(after.cells.get('old-reader')).toBe(before.cells.get('old-reader'));
  expect(readPlannedSignatures(after).has('old')).toBe(false);
  expect(readPlannedSignatures(after).has('renamed')).toBe(false);
  expect(readPlannedSignatures(after).get('old-reader')).toBe('b');
  expect([...after.sent]).toEqual([
    ['renamed#0', {isPlaying: true}],
    ['old-reader#0', {isPlaying: true}]
  ]);
  expect(before.cells.has('old')).toBe(true);
  expect(before.cells.has('renamed')).toBe(false);
  expect(before.sent.has('old#0')).toBe(true);
  expect(onChange).toHaveBeenCalledTimes(1);

  store.update(run => applyRuntimeMessage(run, finished('renamed')));
  expect(store.read().cells.get('renamed')?.controls).toEqual([
    {kind: 'play', id: 0, label: 'Clock', isPlaying: true}
  ]);
  expect(store.read().cells.get('renamed')?.controlState).toEqual([
    {kind: 'play', id: 0, label: undefined, exportName: 'Clock', value: {isPlaying: true, seconds: 17}}
  ]);
});

test('a rename the runtime keeps moves the run and what it last ran with, and keeps its view', () => {
  const store = createRunStore();
  store.update(run =>
    prepareRunSignatures(
      run,
      1,
      new Map([
        ['old', 'a'],
        ['old-reader', 'b']
      ]),
      ['old', 'old-reader']
    )
  );
  store.update(run => applyRuntimeMessage(run, finished('old')));
  store.update(run => applyRuntimeMessage(run, finished('old-reader')));
  const before = store.read();

  store.update(run => moveRunCellName(run, 'old', 'renamed', 'rekeyed'));

  const after = store.read();
  expect(after.cells.get('renamed')).toBe(before.cells.get('old'));
  expect(readPlannedSignatures(after).has('old')).toBe(false);
  expect(readPlannedSignatures(after).get('renamed')).toBe('a');
  expect(readPlannedSignatures(after).get('old-reader')).toBe('b');
});

test('deleting a renamed cell clears its checkpoint and pending moves without touching prefix neighbours', () => {
  const store = createRunStore();
  store.update(run => applyRuntimeMessage(run, finished('old')));
  store.update(run => applyRuntimeMessage(run, finished('renamed-reader')));
  store.update(run => sendControlValue(run, 'old', 0, {isPlaying: true}));
  store.update(run => sendControlValue(run, 'renamed-reader', 0, {isPlaying: true}));
  store.update(run => moveRunCellName(run, 'old', 'renamed', 'retired'));
  store.update(run => removeRunCell(run, 'renamed'));
  expect(store.read().cells.has('renamed')).toBe(false);
  expect(store.read().sent.has('renamed#0')).toBe(false);
  expect(store.read().cells.get('renamed-reader')?.controlState[0]?.value).toEqual({
    isPlaying: true,
    seconds: 17
  });
  expect(store.read().sent.has('renamed-reader#0')).toBe(true);
});

test('deletion clears successful and queued inputs before the same name is reused', () => {
  const store = createRunStore();
  const signatures = new Map([
    ['old', 'a'],
    ['old-reader', 'b']
  ]);
  store.update(run => prepareRunSignatures(run, 1, signatures, ['old', 'old-reader']));
  store.update(run => applyRuntimeMessage(run, finished('old')));
  store.update(run => applyRuntimeMessage(run, finished('old-reader')));
  store.update(run => prepareRunSignatures(run, 2, signatures, ['old']));
  store.update(run => removeRunCell(run, 'old'));
  expect(readPlannedSignatures(store.read()).has('old')).toBe(false);
  expect(readPlannedSignatures(store.read()).get('old-reader')).toBe('b');
});

test('run intent follows a renamed cell and leaves no pending state for a deleted name', () => {
  const store = createRunStore();
  store.update(run => ({...run, preparing: new Map([[Symbol(), new Set(['old', 'other'])]])}));
  store.update(run => moveRunCellName(run, 'old', 'renamed', 'retired'));
  expect(readCellTurn(store.read(), 'old')).toBe('not queued');
  expect(readCellTurn(store.read(), 'renamed')).toBe('requested');
  store.update(run => removeRunCell(run, 'renamed'));
  expect(readCellTurn(store.read(), 'renamed')).toBe('not queued');
  expect(readCellTurn(store.read(), 'other')).toBe('requested');
});

test('a queued start keeps its completed source after an unrelated newer completion', () => {
  const store = createRunStore();
  for (const runId of [0, 1, 2]) {
    const expressions = runId === 1 ? ['right', 'left'] : ['left', 'right'];
    store.update(run => prepareRunSources(run, runId, new Map([['held', {expressions}]])));
    store.update(run => prepareRunSignatures(run, runId, new Map([['held', `source${runId}`]]), []));
  }
  const retained = new Set([0, 1, 2]);
  const reports: number[] = [];
  const stop = store.subscribeRuntimeMessages(report => {
    if (report.message.type === 'cell-finished') {
      reports.push(store.read().cells.get('held')!.completedRevision);
      store.update(run => sendControlValue(run, 'held', 0, {isPlaying: true}));
    }
  });
  store.receive({channel: 'typerion-runtime', type: 'run-finished', runId: 1}, 2, retained);
  store.receive({channel: 'typerion-runtime', type: 'run-finished', runId: 2}, 2, retained);
  store.receive({channel: 'typerion-runtime', type: 'cell-started', runId: 1, name: 'held'}, 2, retained);
  store.receive(finished('held'), 2, retained);
  stop();
  expect(store.read().cells.get('held')?.textSource?.expressions).toEqual(['right', 'left']);
  expect(store.read().lastRunSignatureByCell.get('held')).toBe('source1');
  expect(store.read().cells.get('held')?.controls).toEqual([
    {kind: 'play', id: 0, label: 'Clock', isPlaying: true}
  ]);
  expect(reports).toEqual([1]);
  store.receive({channel: 'typerion-runtime', type: 'run-finished', runId: 0}, 2, new Set([2]));
  expect(store.read().sourcesByRun.has(1)).toBe(false);
});

function finished(name: string): RuntimeMessage {
  return {
    channel: 'typerion-runtime',
    type: 'cell-finished',
    runId: 1,
    name,
    durationMs: 1,
    exports: [{name: 'value', preview: '42'}],
    controls: [{kind: 'play', id: 0, label: 'Clock', isPlaying: false}],
    display: undefined,
    controlState: [
      {
        kind: 'play',
        id: 0,
        label: undefined,
        exportName: 'Clock',
        value: {isPlaying: false, seconds: 17}
      }
    ]
  };
}
