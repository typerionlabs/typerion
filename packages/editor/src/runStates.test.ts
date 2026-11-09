import type {ControlDescriptor, ControlSnapshot, RuntimeMessage} from '@typerionlabs/runtime';
import {MAX_LOG_ENTRIES} from '@typerionlabs/runtime/schemas';
import {expect, test} from 'vitest';

import {
  applyRuntimeMessage,
  askToStop,
  NO_RUN,
  pickTableMatch,
  pickTableRows,
  prepareRunSources,
  readNextPickRevision,
  sendControlValue
} from '#/runStates.ts';
import type {NotebookRun} from '#/runStates.ts';
import {projectTextValues} from '#/textValues.ts';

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

test('a pending source never relabels an old live update before the next cell start', () => {
  const original = {source: '${left} ${right}', expressions: ['left', 'right']};
  const replacement = {source: '${right} ${left}', expressions: ['right', 'left']};
  let run = prepareRunSources(NO_RUN, 0, new Map([['a', original]]));
  run = applyAll(
    [started(0), {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['left one', 'right one']}],
    run
  );
  run = prepareRunSources(run, 1, new Map([['a', replacement]]));
  run = applyRuntimeMessage(run, {
    channel: CHANNEL,
    type: 'cell-text',
    name: 'a',
    values: ['left two', 'right two']
  });
  expect(run.cells.get('a')?.text?.source).toBe(original.source);
  expect(projectTextValues(run.cells.get('a')?.text).get('left')).toEqual(['left two']);
  expect(projectTextValues(run.cells.get('a')?.text).get('right')).toEqual(['right two']);

  run = applyAll(
    [started(1), {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['right three', 'left three']}],
    run
  );
  expect(run.cells.get('a')?.text?.source).toBe(replacement.source);
  expect(projectTextValues(run.cells.get('a')?.text).get('left')).toEqual(['left three']);
  expect(projectTextValues(run.cells.get('a')?.text).get('right')).toEqual(['right three']);
});

test('queued checked runs keep the source belonging to each runtime request', () => {
  const original = {source: '${left} ${right}', expressions: ['left', 'right']};
  const replacement = {source: '${right} ${left}', expressions: ['right', 'left']};
  let run = prepareRunSources(NO_RUN, 0, new Map([['a', original]]));
  run = prepareRunSources(run, 1, new Map([['a', replacement]]));
  run = applyAll(
    [started(0), {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['left one', 'right one']}],
    run
  );
  expect(projectTextValues(run.cells.get('a')?.text)).toEqual(
    new Map([
      ['left', ['left one']],
      ['right', ['right one']]
    ])
  );

  run = applyAll(
    [
      {channel: CHANNEL, type: 'run-finished', runId: 0},
      started(0),
      {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['left two', 'right two']}
    ],
    run
  );
  expect(projectTextValues(run.cells.get('a')?.text)).toEqual(
    new Map([
      ['left', ['left two']],
      ['right', ['right two']]
    ])
  );

  run = applyAll(
    [started(1), {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['right three', 'left three']}],
    run
  );
  expect(projectTextValues(run.cells.get('a')?.text)).toEqual(
    new Map([
      ['left', ['left three']],
      ['right', ['right three']]
    ])
  );
});

test.each(['first', 'replacement'] as const)(
  'a skipped %s run recovers with its checked expression order after completion',
  scenario => {
    const original = {source: '${left} ${right}', expressions: ['left', 'right']};
    const replacement = {source: '${right} ${left}', expressions: ['right', 'left']};
    let run = NO_RUN;
    if (scenario === 'replacement') {
      run = prepareRunSources(run, 0, new Map([['a', original]]));
      run = applyAll(
        [
          started(0),
          {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['left kept', 'right kept']},
          {channel: CHANNEL, type: 'run-finished', runId: 0}
        ],
        run
      );
    }
    run = prepareRunSources(run, 1, new Map([['a', replacement]]));
    run = applyRuntimeMessage(run, {
      channel: CHANNEL,
      type: 'cell-skipped',
      runId: 1,
      name: 'a',
      blockedBy: 'origin'
    });
    if (scenario === 'replacement') {
      expect(projectTextValues(run.cells.get('a')?.text)).toEqual(
        new Map([
          ['left', ['left kept']],
          ['right', ['right kept']]
        ])
      );
    }
    run = applyAll(
      [
        {channel: CHANNEL, type: 'run-finished', runId: 1},
        started(1),
        {
          channel: CHANNEL,
          type: 'cell-text',
          name: 'a',
          values: ['right recovered', 'left recovered']
        }
      ],
      run
    );
    expect(projectTextValues(run.cells.get('a')?.text)).toEqual(
      new Map([
        ['left', ['left recovered']],
        ['right', ['right recovered']]
      ])
    );
  }
);

test('a completion releases older unreported sources but keeps later queued requests', () => {
  const original = {source: '${left} ${right}', expressions: ['left', 'right']};
  const replacement = {source: '${right} ${left}', expressions: ['right', 'left']};
  let run = prepareRunSources(NO_RUN, 0, new Map([['a', original]]));
  run = prepareRunSources(run, 1, new Map([['a', original]]));
  run = prepareRunSources(run, 2, new Map([['a', replacement]]));
  run = applyRuntimeMessage(run, {channel: CHANNEL, type: 'run-finished', runId: 1});
  expect([...run.sourcesByRun.keys()]).toEqual([2]);
  run = applyAll(
    [started(2), {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['right queued', 'left queued']}],
    run
  );
  expect(projectTextValues(run.cells.get('a')?.text)).toEqual(
    new Map([
      ['left', ['left queued']],
      ['right', ['right queued']]
    ])
  );
  run = applyRuntimeMessage(run, {channel: CHANNEL, type: 'run-finished', runId: 2});
  expect([...run.sourcesByRun.keys()]).toEqual([]);
});

test.each(['failed', 'skipped'] as const)(
  'a %s replacement retains the last complete text and its own expression order',
  outcome => {
    const original = {source: '${left} ${right}', expressions: ['left', 'right']};
    const replacement = {source: '${right} ${left}', expressions: ['right', 'left']};
    let run = prepareRunSources(NO_RUN, 0, new Map([['a', original]]));
    run = applyAll(
      [started(0), {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['left kept', 'right kept']}],
      run
    );
    run = prepareRunSources(run, 1, new Map([['a', replacement]]));
    const messages: readonly RuntimeMessage[] =
      outcome === 'failed'
        ? [
            started(1),
            {
              channel: CHANNEL,
              type: 'cell-failed',
              runId: 1,
              name: 'a',
              durationMs: 1,
              error: 'Replacement failed.'
            }
          ]
        : [{channel: CHANNEL, type: 'cell-skipped', runId: 1, name: 'a', blockedBy: 'origin'}];
    run = applyAll(messages, run);
    expect(run.cells.get('a')?.text?.source).toBe(original.source);
    expect(projectTextValues(run.cells.get('a')?.text).get('left')).toEqual(['left kept']);
    expect(projectTextValues(run.cells.get('a')?.text).get('right')).toEqual(['right kept']);
  }
);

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

test('matches and explicit picks share revisions, and stale reconciliation cannot replace a newer pick', () => {
  const match = {search: 'x', filters: [], exceptRowIds: ['x2']};
  const matched = pickTableMatch(NO_RUN, 'a', match, readNextPickRevision(NO_RUN, 'a'));
  const cleared = pickTableRows(matched, 'a', [], readNextPickRevision(matched, 'a'));

  expect(matched.cells.get('a')?.picks).toEqual({rowIds: [], match, revision: 1, dropped: 0});
  expect(applyRuntimeMessage(cleared, selection([], 1)).cells.get('a')?.picks).toEqual({
    rowIds: [],
    revision: 2,
    dropped: 0
  });
  expect(pickTableMatch(cleared, 'a', match, 1).cells.get('a')?.picks).toBe(cleared.cells.get('a')?.picks);
  expect(pickTableRows(matched, 'a', ['old'], 0).cells.get('a')?.picks).toBe(matched.cells.get('a')?.picks);
});

test('an invalidated match drops to runtime row picks, while a successful rerun retains its match', () => {
  const match = {
    search: '',
    filters: [{column: 'kind', kind: 'text' as const, contains: 'x'}],
    exceptRowIds: []
  };
  const matched = pickTableMatch(NO_RUN, 'a', match, 1);
  const rerun = applyAll([started(1), finished(1, [])], matched);
  const dropped = applyRuntimeMessage(rerun, selection([], 1));

  expect(rerun.cells.get('a')?.picks.match).toEqual(match);
  expect(dropped.cells.get('a')?.picks).toEqual({rowIds: [], revision: 1, dropped: 2});
});

test('runtime reconciliation prunes vanished inclusions without losing the uncapped match', () => {
  const match = {search: 'x', filters: [], includeRowIds: ['outside'], exceptRowIds: ['x2']};
  const matched = pickTableMatch(NO_RUN, 'a', match, 1);
  const retained = {...match, includeRowIds: []};
  const message: RuntimeMessage = {
    channel: CHANNEL,
    type: 'table-match',
    name: 'a',
    match: retained,
    droppedCount: 1,
    revision: 1
  };

  const reconciled = applyRuntimeMessage(matched, message);
  expect(reconciled.cells.get('a')?.picks).toEqual({
    rowIds: [],
    match: retained,
    revision: 1,
    dropped: 1
  });
  const newer = pickTableRows(reconciled, 'a', ['new'], 2);
  expect(applyRuntimeMessage(newer, message).cells.get('a')?.picks).toBe(newer.cells.get('a')?.picks);
  expect(applyRuntimeMessage(NO_RUN, {...message, revision: 3}).cells.get('a')?.picks).toEqual({
    rowIds: [],
    match: retained,
    revision: 3,
    dropped: 1
  });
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

test('canonical clock state keeps elapsed seconds across play/pause and honors explicit reset', () => {
  const snapshot: ControlSnapshot = {
    kind: 'play',
    id: 0,
    label: undefined,
    exportName: 'clock',
    value: {isPlaying: false, seconds: 17}
  };
  const first = applyRuntimeMessage(
    NO_RUN,
    finishedWithState([{kind: 'play', id: 0, label: 'clock', isPlaying: false}], [snapshot])
  );
  const playing = sendControlValue(first, 'a', 0, {isPlaying: true});
  expect(playing.cells.get('a')?.controlState[0]?.value).toEqual({isPlaying: true, seconds: 17});
  const reset = sendControlValue(playing, 'a', 0, {isPlaying: true, seconds: 0});
  const stale = applyRuntimeMessage(
    reset,
    finishedWithState(
      [{kind: 'play', id: 0, label: 'clock', isPlaying: true}],
      [{...snapshot, value: {isPlaying: true, seconds: 17}}]
    )
  );
  expect(stale.cells.get('a')?.controlState[0]?.value).toEqual({isPlaying: true, seconds: 0});
  expect(stale.sent.get('a#0')).toEqual({isPlaying: true, seconds: 0});
  const changedByCode = applyRuntimeMessage(stale, {
    channel: CHANNEL,
    type: 'control-changed',
    name: 'a',
    controlId: 0,
    value: {isPlaying: false, seconds: 4}
  });
  expect(changedByCode.cells.get('a')?.controlState[0]?.value).toEqual({isPlaying: false, seconds: 4});
  expect(changedByCode.sent.has('a#0')).toBe(false);
});

test('a pending move cannot overwrite a different control after source reorders control ids', () => {
  const first: ControlSnapshot = {kind: 'text', id: 0, label: undefined, exportName: 'first', value: 'one'};
  const second: ControlSnapshot = {kind: 'text', id: 1, label: undefined, exportName: 'second', value: 'two'};
  const original = applyRuntimeMessage(
    NO_RUN,
    finishedWithState(
      [
        {...TEXT, label: 'first', value: 'one'},
        {...TEXT, id: 1, label: 'second', value: 'two'}
      ],
      [first, second]
    )
  );
  const pending = sendControlValue(original, 'a', 0, 'typed');
  const reordered = applyRuntimeMessage(
    pending,
    finishedWithState(
      [
        {...TEXT, label: 'second', value: 'two'},
        {...TEXT, id: 1, label: 'first', value: 'typed'}
      ],
      [
        {...second, id: 0},
        {...first, id: 1, value: 'typed'}
      ]
    )
  );
  expect(reordered.cells.get('a')?.controls.map(control => control.kind === 'text' && control.value)).toEqual(
    ['two', 'typed']
  );
  expect(reordered.cells.get('a')?.controlState).toEqual([
    {...second, id: 0},
    {...first, id: 1, value: 'typed'}
  ]);
  expect(reordered.sent.has('a#0')).toBe(false);
});

test('only a successful output commit advances the view revision through reader moves and failed runs', () => {
  const first = applyAll([finished(0, [TOGGLE])]);
  const moved = sendControlValue(first, 'a', 0, true);
  const running = applyAll([started(1)], moved);
  const failed = applyAll(
    [{channel: CHANNEL, type: 'cell-failed', runId: 1, name: 'a', durationMs: 1, error: 'Failed'}],
    running
  );
  const skipped = applyAll(
    [{channel: CHANNEL, type: 'cell-skipped', runId: 2, name: 'a', blockedBy: 'dependency'}],
    failed
  );
  expect([first, moved, running, failed, skipped].map(run => run.cells.get('a')?.completedRevision)).toEqual([
    1, 1, 1, 1, 1
  ]);
  expect(applyAll([finished(3, [TOGGLE])], skipped).cells.get('a')?.completedRevision).toBe(2);
});

/*
 * Helpers.
 */
function finishedWithState(
  controls: readonly ControlDescriptor[],
  controlState: readonly ControlSnapshot[]
): RuntimeMessage {
  return {
    channel: CHANNEL,
    type: 'cell-finished',
    runId: 0,
    name: 'a',
    durationMs: 1,
    exports: [],
    controls: [...controls],
    controlState: [...controlState]
  };
}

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
