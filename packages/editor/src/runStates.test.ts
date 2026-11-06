import type {ControlDescriptor, RuntimeMessage} from '@typerionlabs/runtime';
import {MAX_LOG_ENTRIES} from '@typerionlabs/runtime/schemas';
import {expect, test} from 'vitest';

import {
  applyRuntimeMessage,
  askToStop,
  NO_RUN,
  pickTableRows,
  readNextPickRevision,
  sendControlValue
} from '#/runStates.ts';
import type {NotebookRun} from '#/runStates.ts';

/*
 * Constants.
 */

const CHANNEL = 'typerion-runtime';

const TOGGLE: ControlDescriptor = {kind: 'toggle', id: 0, label: undefined, value: false};

const TEXT: ControlDescriptor = {
  kind: 'text',
  id: 0,
  label: undefined,
  value: '',
  defaultValue: '',
  lines: 1,
  placeholder: undefined
};

/*
 * Tests.
 */

test("a rerun, as a clock's tick makes, keeps the last run's log and legend until its own run ends", () => {
  const first = applyAll([
    started(0),
    {channel: CHANNEL, type: 'cell-log', name: 'a', entries: [{level: 'log', text: 'first'}], omitted: 0},
    {channel: CHANNEL, type: 'cell-legend', name: 'a', entries: [{ink: 'blue', label: 'water'}]},
    finished(0, [])
  ]);

  const rerunning = applyAll([started(1)], first);
  const rerun = applyAll([finished(1, [])], rerunning);

  expect(rerunning.cells.get('a')).toMatchObject({
    status: 'running',
    logs: [{text: 'first'}],
    legend: [{label: 'water'}]
  });
  expect(rerun.cells.get('a')).toMatchObject({logs: [], legend: []});
});

test('a log past its cap drops its oldest lines and counts them', () => {
  const entries = Array.from({length: MAX_LOG_ENTRIES}, (_, index) => ({
    level: 'log' as const,
    text: `${index}`
  }));

  const run = applyAll([
    {channel: CHANNEL, type: 'cell-log', name: 'a', entries, omitted: 2},
    {channel: CHANNEL, type: 'cell-log', name: 'a', entries: [{level: 'warn', text: 'last'}], omitted: 0}
  ]);

  const cell = run.cells.get('a');
  expect(cell?.logs).toHaveLength(MAX_LOG_ENTRIES);
  expect(cell?.logs.at(0)?.text).toBe('1');
  expect(cell?.logs.at(-1)?.text).toBe('last');
  expect(cell?.omittedLogs).toBe(3);
});

test('a failed run drops the exports of the run before, which no longer hold', () => {
  const run = applyAll([
    {
      channel: CHANNEL,
      type: 'cell-finished',
      runId: 0,
      name: 'a',
      durationMs: 1,
      exports: [{name: 'answer', preview: '42'}],
      controls: []
    },
    {channel: CHANNEL, type: 'cell-failed', runId: 1, name: 'a', durationMs: 1, error: 'Boom'}
  ]);

  expect(run.cells.get('a')).toMatchObject({status: 'failed', exports: [], error: 'Boom'});
});

test("a control the cell's code moved is drawn at its new value", () => {
  const run = applyAll([
    finished(0, [TOGGLE]),
    {channel: CHANNEL, type: 'control-changed', name: 'a', controlId: 0, value: true}
  ]);

  expect(run.cells.get('a')).toMatchObject({controls: [{value: true}]});
});

test('a move a reader sent stays drawn over a run that started before it, until a run draws it', () => {
  const sent = sendControlValue(applyAll([finished(0, [TEXT])]), 'a', 0, 'hello');

  const stale = applyAll([finished(1, [{...TEXT, value: 'hel'}])], sent);
  const caughtUp = applyAll(
    [finished(2, [{...TEXT, value: 'hello'}]), finished(3, [{...TEXT, value: 'set by code'}])],
    stale
  );

  expect(stale.cells.get('a')).toMatchObject({controls: [{value: 'hello'}]});
  expect(caughtUp.cells.get('a')).toMatchObject({controls: [{value: 'set by code'}]});
});

test("only the runtime's answer to the reader's latest picks says what stays picked", () => {
  const picked = pickTableRows(NO_RUN, 'a', ['x', 'y'], readNextPickRevision(NO_RUN, 'a'));
  const repicked = pickTableRows(picked, 'a', ['x', 'y', 'z'], readNextPickRevision(picked, 'a'));

  const stale = applyAll([selection(['x'], 1)], repicked);
  const current = applyAll([selection(['x'], 2)], repicked);

  expect(repicked.cells.get('a')?.picks).toEqual({rowIds: ['x', 'y', 'z'], revision: 2, dropped: 0});
  expect(stale.cells.get('a')?.picks).toEqual({rowIds: ['x', 'y', 'z'], revision: 2, dropped: 0});
  expect(current.cells.get('a')?.picks).toEqual({rowIds: ['x'], revision: 2, dropped: 2});
});

test('a skipped run keeps the picks the runtime keeps, so the next pick counts on from them', () => {
  const picked = pickTableRows(NO_RUN, 'a', ['x'], 3);

  const skipped = applyAll(
    [{channel: CHANNEL, type: 'cell-skipped', runId: 1, name: 'a', blockedBy: 'b'}],
    picked
  );

  expect(skipped.cells.get('a')?.picks).toEqual({rowIds: ['x'], revision: 3, dropped: 0});
  expect(readNextPickRevision(skipped, 'a')).toBe(4);
});

test("a signal's new value after its cell's run replaces that export's preview alone", () => {
  const run = applyAll([
    started(0),
    {
      channel: CHANNEL,
      type: 'cell-finished',
      runId: 0,
      name: 'a',
      durationMs: 1,
      exports: [
        {name: 'picked', preview: 'signal []'},
        {name: 'other', preview: '1'}
      ],
      controls: [],
      display: undefined
    }
  ]);

  const changed = applyAll(
    [
      {
        channel: CHANNEL,
        type: 'exports-changed',
        name: 'a',
        exports: [{name: 'picked', preview: 'signal [1]'}]
      }
    ],
    run
  );

  expect(changed.cells.get('a')?.exports).toEqual([
    {name: 'picked', preview: 'signal [1]'},
    {name: 'other', preview: '1'}
  ]);
});

test('a run the reader stopped fails as stopped, and the next run starts unstopped', () => {
  const running = applyAll([started(0)]);
  const failed: RuntimeMessage = {
    channel: CHANNEL,
    type: 'cell-failed',
    runId: 0,
    name: 'a',
    durationMs: 10_000,
    error: 'This cell was stopped before it finished.'
  };

  const stopped = applyAll([failed], askToStop(running, 'a'));
  const failedAlone = applyAll([failed], running);
  const rerun = applyAll([started(1)], stopped);

  expect(stopped.cells.get('a')?.stop).toBe('stopped');
  expect(failedAlone.cells.get('a')?.stop).toBe('none');
  expect(rerun.cells.get('a')?.stop).toBe('none');
});

/*
 * Helpers.
 */

function applyAll(messages: readonly RuntimeMessage[], run: NotebookRun = NO_RUN): NotebookRun {
  return messages.reduce(applyRuntimeMessage, run);
}

function started(runId: number): RuntimeMessage {
  return {channel: CHANNEL, type: 'cell-started', runId, name: 'a'};
}

function finished(runId: number, controls: readonly ControlDescriptor[]): RuntimeMessage {
  return {
    channel: CHANNEL,
    type: 'cell-finished',
    runId,
    name: 'a',
    durationMs: 1,
    exports: [],
    controls: [...controls]
  };
}

function selection(rowIds: readonly string[], revision: number): RuntimeMessage {
  return {
    channel: CHANNEL,
    type: 'table-selection',
    name: 'a',
    rowIds: [...rowIds],
    droppedCount: 2,
    revision
  };
}
