import type {ControlDescriptor, ControlSnapshot, ControlValue, RuntimeMessage} from '@typerionlabs/runtime';
import {describeFileChoice} from '@typerionlabs/runtime';
import {MAX_LOG_ENTRIES} from '@typerionlabs/runtime/schemas';
import {describe, expect, test} from 'vitest';

import {applyControlValue} from '#/controlValues.ts';
import {deriveDraftReadiness} from '#/draftReadiness.ts';
import {prepareRunSignatures, prepareRunSources} from '#/readerProgram.ts';
import {createRunLoading} from '#/runLoading.ts';
import {FROZEN_NOTICE, LOST_NOTICE} from '#/runningRecord.ts';
import {
  applyRuntimeMessage,
  askToStop,
  holdForErrors,
  holdUnfinishedCells,
  holdUnsentMove,
  IDLE_RUN,
  listMovesToSend,
  listUnsentMoveCells,
  NO_RUN,
  pickTableMatch,
  pickTableRows,
  readNextPickRevision,
  readCellTurn,
  readPlannedSignatures,
  retainRunSources,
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

const OPTIONS = [
  {value: 'a', label: 'A', icon: undefined},
  {value: 'b', label: 'B', icon: undefined}
];

const SLIDER: ControlDescriptor = {
  kind: 'slider',
  id: 0,
  label: 'Amount',
  min: 1,
  max: 3,
  step: 1,
  value: 1,
  defaultValue: 1,
  unit: undefined,
  scale: 'linear',
  isReversed: false
};

const YEARS: Extract<ControlDescriptor, {kind: 'chartPick'}> = {
  kind: 'chartPick',
  id: 0,
  label: 'Years',
  bindingId: 'recorded-years',
  axes: [
    {
      kind: 'category',
      channel: 'x',
      title: 'Years',
      categories: Array.from({length: 35}, (_, index) => 1992 + index),
      isOrdered: true
    }
  ],
  value: [{kind: 'all'}]
};

const SLIDER_SNAPSHOT: ControlSnapshot = {
  kind: 'slider',
  id: 0,
  label: 'Amount',
  exportName: undefined,
  value: 1
};

/**
 * Two unlabelled text controls a run describes by their exports, before and after the source swaps them,
 * so the same id holds the other export.
 */
const UNSWAPPED: readonly ControlDescriptor[] = [
  {...TEXT, label: 'first', value: 'one'},
  {...TEXT, id: 1, label: 'second', value: 'two'}
];

/** Two unlabelled text controls as an older runtime describes them, with no name of their own. */
const UNLABELLED: readonly ControlDescriptor[] = [
  {...TEXT, value: 'one'},
  {...TEXT, id: 1, value: 'two'}
];

/** Their live snapshots, which name each by its export, in the recorded order and swapped. */
const UNSWAPPED_BY_EXPORT: readonly ControlSnapshot[] = [
  {kind: 'text', id: 0, label: undefined, exportName: 'first', value: 'one'},
  {kind: 'text', id: 1, label: undefined, exportName: 'second', value: 'two'}
];

const SWAPPED_BY_EXPORT: readonly ControlSnapshot[] = [
  {kind: 'text', id: 0, label: undefined, exportName: 'second', value: 'two'},
  {kind: 'text', id: 1, label: undefined, exportName: 'first', value: 'one'}
];

const SWAPPED: readonly ControlDescriptor[] = [
  {...TEXT, label: 'second', value: 'two'},
  {...TEXT, id: 1, label: 'first', value: 'one'}
];

/** A recorded control of each kind a reader moves by value, the move, and the live run's own snapshot. */
const EARLY_MOVES: readonly {
  readonly control: ControlDescriptor;
  readonly moved: ControlValue;
  readonly snapshot: ControlSnapshot;
}[] = [
  {control: SLIDER, moved: 3, snapshot: SLIDER_SNAPSHOT},
  readEarlyMove(
    {
      kind: 'range',
      id: 0,
      label: 'Span',
      min: 0,
      max: 10,
      step: 1,
      value: [0, 10],
      defaultValue: [0, 10],
      unit: undefined,
      scale: 'linear',
      isReversed: false
    },
    [2, 4]
  ),
  readEarlyMove(
    {
      kind: 'number',
      id: 0,
      label: 'Count',
      min: undefined,
      max: undefined,
      step: undefined,
      value: 1,
      defaultValue: 1,
      unit: undefined
    },
    5
  ),
  readEarlyMove({...TEXT, label: 'Name'}, 'milo'),
  readEarlyMove(
    {
      kind: 'date',
      id: 0,
      label: 'Day',
      value: '2026-01-01',
      defaultValue: '2026-01-01',
      min: undefined,
      max: undefined
    },
    '2026-02-03'
  ),
  readEarlyMove(
    {
      kind: 'dateRange',
      id: 0,
      label: 'Days',
      value: ['2026-01-01', '2026-01-31'],
      defaultValue: ['2026-01-01', '2026-01-31'],
      min: undefined,
      max: undefined
    },
    ['2026-01-05', '2026-01-09']
  ),
  readEarlyMove(
    {
      kind: 'datetime',
      id: 0,
      label: 'When',
      value: '2026-01-01T09:00',
      defaultValue: '2026-01-01T09:00',
      timeZone: undefined
    },
    '2026-01-01T17:30'
  ),
  readEarlyMove({kind: 'color', id: 0, label: 'Ink', value: '#000000', defaultValue: '#000000'}, '#ff8800'),
  readEarlyMove({kind: 'choice', id: 0, label: 'Kind', options: OPTIONS, value: 'a'}, 'b'),
  readEarlyMove({kind: 'multiselect', id: 0, label: 'Kinds', options: OPTIONS, value: []}, ['b']),
  readEarlyMove({...TOGGLE, label: 'Shown'}, true),
  readEarlyMove({kind: 'button', id: 0, label: 'Go', value: 0}, 1),
  {
    control: {kind: 'play', id: 0, label: 'sweep', isPlaying: false},
    moved: {isPlaying: true},
    snapshot: {
      kind: 'play',
      id: 0,
      label: 'sweep',
      exportName: undefined,
      value: {isPlaying: false, seconds: 0}
    }
  }
];

/*
 * Tests.
 */
test('loading detail belongs to the active body and ends at execution, Stop or failure', () => {
  const detail = (runId: number): RuntimeMessage => ({
    channel: CHANNEL,
    type: 'cell-loading',
    runId,
    name: 'a',
    loading: {phase: 'engine-download', language: 'Python'}
  });
  const running = applyRuntimeMessage(NO_RUN, started(1));
  const loading = applyRuntimeMessage(running, detail(1));
  expect(loading.cells.get('a')?.loading?.progress).toEqual({phase: 'engine-download', language: 'Python'});
  const newer = applyRuntimeMessage(loading, started(2));
  expect(applyRuntimeMessage(newer, detail(1))).toBe(newer);
  expect(newer.cells.get('a')?.loading).toBeUndefined();
  const executing = applyRuntimeMessage(loading, {
    channel: CHANNEL,
    type: 'cell-loading',
    runId: 1,
    name: 'a',
    loading: {phase: 'executing'}
  });
  expect(executing.cells.get('a')?.loading).toBeUndefined();
  expect(applyRuntimeMessage(executing, detail(1))).toBe(executing);
  const stopped = askToStop(loading, 'a');
  expect(stopped.cells.get('a')?.loading).toBeUndefined();
  expect(applyRuntimeMessage(stopped, detail(1))).toBe(stopped);
  const failed = applyRuntimeMessage(loading, {
    channel: CHANNEL,
    type: 'cell-failed',
    runId: 1,
    name: 'a',
    durationMs: 1,
    error: 'failed'
  });
  expect(failed.cells.get('a')?.loading).toBeUndefined();
  expect(applyRuntimeMessage(failed, detail(1))).toBe(failed);
});

test('loading wording uses known batches and completed work, retaining full descriptions', () => {
  expect(createRunLoading({phase: 'packages', names: ['pandas']})).toMatchObject({
    visible: 'Loading pandas…'
  });
  expect(createRunLoading({phase: 'packages', names: ['numpy', 'pandas']})).toMatchObject({
    visible: 'Loading numpy, pandas…'
  });
  expect(createRunLoading({phase: 'packages', names: ['numpy', 'pandas', 'scipy']})).toMatchObject({
    visible: 'Loading numpy, pandas (+1)…'
  });
  expect(
    createRunLoading({phase: 'packages', names: ['numpy', 'pandas', 'scipy', 'six', 'pint']})
  ).toMatchObject({
    visible: 'Loading numpy, pandas (+3)…',
    description: 'Loading numpy, pandas, scipy, six, pint…'
  });
  expect(createRunLoading({phase: 'wheel-download', name: 'pint', completed: 1, total: 5})).toMatchObject({
    visible: 'Downloading pint (1 of 5 downloaded)…',
    speech: 'Downloading pint…'
  });
  expect(createRunLoading({phase: 'wheel-install', name: 'pint', completed: 0, total: 5})).toMatchObject({
    visible: 'Installing pint (0 of 5 installed)…'
  });
  expect(createRunLoading({phase: 'archive-download', name: 'ggplot2', installed: 0})).toMatchObject({
    visible: 'Downloading ggplot2…'
  });
  expect(createRunLoading({phase: 'archive-install', name: 'ggplot2', installed: 3})).toMatchObject({
    visible: 'Installing ggplot2 (3 installed)…'
  });
  expect(createRunLoading({phase: 'executing'})).toBeUndefined();
});

test('a cell a sent run executes waits its turn until it starts, and a run that ends frees the rest', () => {
  const sent = prepareRunSignatures(NO_RUN, 0, new Map([['a', 'a0']]), ['a', 'b']);
  expect(readCellTurn(sent, 'a')).toBe('queued');
  const running = applyRuntimeMessage(sent, {channel: CHANNEL, type: 'cell-started', runId: 0, name: 'a'});
  expect(readCellTurn(running, 'a')).toBe('not queued');
  expect(readCellTurn(running, 'b')).toBe('queued');
  const ended = applyRuntimeMessage(running, {channel: CHANNEL, type: 'run-finished', runId: 0});
  expect(readCellTurn(ended, 'b')).toBe('not queued');
});

test('a rejected request settles running, queued and preparing cells while keeping previous results', () => {
  const display = {kind: 'svg', markup: '<svg aria-label="Previous drawing"></svg>'} as const;
  const recorded: NotebookRun = {
    ...NO_RUN,
    cells: new Map([
      [
        'recorded',
        {
          ...IDLE_RUN,
          status: 'finished',
          hasRecordedResult: true,
          display,
          outdated: [{name: 'input', kind: 'changed'}]
        }
      ],
      ['current-record', {...IDLE_RUN, status: 'finished', hasRecordedResult: true, display}]
    ])
  };
  const previous = applyRuntimeMessage(recorded, {...finished(0, []), display});
  const queued = prepareRunSignatures(
    prepareRunSources(
      previous,
      1,
      new Map(['a', 'queued', 'recorded', 'current-record'].map(name => [name, {expressions: []}]))
    ),
    1,
    new Map([
      ['a', 'a1'],
      ['queued', 'queued1']
    ]),
    ['a', 'queued']
  );
  const pending = {
    ...applyRuntimeMessage(queued, started(1)),
    preparing: new Map([[Symbol(), new Set(['preparing'])]])
  };
  const refused = applyRuntimeMessage(pending, {
    channel: CHANNEL,
    type: 'uncaught',
    cause: 'unreadable-host-message',
    error: "This run couldn't start. Try again. If it still won't start, reload the page."
  });
  for (const name of ['a', 'queued', 'preparing', 'recorded', 'current-record']) {
    expect(readCellTurn(refused, name)).toBe('not queued');
    expect(refused.cells.get(name)).toMatchObject({
      status: 'failed',
      startedAtMs: undefined,
      next: undefined,
      error: undefined
    });
  }
  expect(refused.cells.get('a')?.display).toBe(display);
  expect(refused.cells.get('recorded')?.display).toBe(display);
  expect(refused.pendingRunId).toBeUndefined();
  expect(readPlannedSignatures(refused).get('queued')).toBeUndefined();
});

test("a cell keeps the globals its last run's body made, and a later run that makes none clears them", () => {
  const leaked = applyAll([
    finished(1, []),
    {channel: CHANNEL, type: 'cell-leaked-globals', name: 'a', names: ['sharedTotal']}
  ]);
  expect(leaked.cells.get('a')?.leakedGlobals).toEqual(['sharedTotal']);

  expect(applyAll([finished(2, [])], leaked).cells.get('a')?.leakedGlobals).toEqual([]);
});

test('an unfinished visit shows its notice until an explicit run succeeds', () => {
  const held = holdUnfinishedCells(NO_RUN, ['a']);
  expect(held.cells.get('a')).toMatchObject({status: 'failed', error: FROZEN_NOTICE});
  const running = applyRuntimeMessage(held, started(1));
  expect(running.cells.get('a')?.status).toBe('running');
  const completed = applyRuntimeMessage(running, finished(1, []));
  expect(completed.cells.get('a')).toMatchObject({status: 'finished', error: undefined});
});

test('a lost body goes idle with its notice and leaves other cells unchanged', () => {
  const running = applyRuntimeMessage(applyRuntimeMessage(NO_RUN, started(1)), {
    channel: CHANNEL,
    type: 'cell-started',
    runId: 1,
    name: 'beside'
  });
  const held = holdUnfinishedCells(running, ['a'], 'frame-lost');
  expect(held.cells.get('a')).toMatchObject({
    status: 'idle',
    startedAtMs: undefined,
    error: LOST_NOTICE,
    next: undefined
  });
  expect(held.cells.get('beside')).toBe(running.cells.get('beside'));
});

test("a package cost stays on its cell through a rerun that installs nothing, beside the output it doesn't move", () => {
  const cost: RuntimeMessage = {
    channel: CHANNEL,
    type: 'cell-package-cost',
    name: 'a',
    ecosystem: 'cran',
    packages: ['dplyr'],
    bytes: 7_200_000
  };
  const display = {kind: 'svg', markup: '<svg></svg>'} as const;
  const finished: RuntimeMessage = {
    channel: CHANNEL,
    type: 'cell-finished',
    runId: 0,
    name: 'a',
    durationMs: 1,
    exports: [],
    controls: [],
    display
  };
  let run = applyAll([started(0), cost, finished], NO_RUN);
  expect(run.cells.get('a')?.packageCost).toEqual({packages: ['dplyr'], bytes: 7_200_000});

  run = applyAll([started(1)], run);
  expect(run.cells.get('a')).toMatchObject({status: 'running', display, packageCost: {bytes: 7_200_000}});
  run = applyAll([{...finished, runId: 1}], run);
  expect(run.cells.get('a')?.packageCost).toEqual({packages: ['dplyr'], bytes: 7_200_000});
});

test('a pending source never relabels an old live update before the next cell start', () => {
  const original = {expressions: ['left', 'right']};
  const replacement = {expressions: ['right', 'left']};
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
  expect(run.cells.get('a')?.text?.expressions).toEqual(original.expressions);
  expect(projectTextValues(run.cells.get('a')?.text).get('left')).toEqual(['left two']);
  expect(projectTextValues(run.cells.get('a')?.text).get('right')).toEqual(['right two']);

  run = applyAll(
    [started(1), {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['right three', 'left three']}],
    run
  );
  expect(run.cells.get('a')?.text?.expressions).toEqual(replacement.expressions);
  expect(projectTextValues(run.cells.get('a')?.text).get('left')).toEqual(['left three']);
  expect(projectTextValues(run.cells.get('a')?.text).get('right')).toEqual(['right three']);
});

test('queued checked runs keep the source belonging to each runtime request', () => {
  const original = {expressions: ['left', 'right']};
  const replacement = {expressions: ['right', 'left']};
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

test('an independent completion preserves older queued source and signatures until that run ends', () => {
  const original = {expressions: ['left', 'right']};
  const replacement = {expressions: ['right', 'left']};
  const quick = {expressions: ['quick']};
  let run = prepareRunSources(
    NO_RUN,
    0,
    new Map([
      ['a', original],
      ['b', quick]
    ])
  );
  run = prepareRunSignatures(
    run,
    0,
    new Map([
      ['a', 'a0'],
      ['b', 'b0']
    ]),
    ['a']
  );
  run = prepareRunSources(
    run,
    1,
    new Map([
      ['a', replacement],
      ['b', quick]
    ])
  );
  run = prepareRunSignatures(
    run,
    1,
    new Map([
      ['a', 'a1'],
      ['b', 'b1']
    ]),
    ['b']
  );
  run = applyAll(
    [
      {channel: CHANNEL, type: 'cell-started', runId: 1, name: 'b'},
      {...finishedWithState([], []), runId: 1, name: 'b'},
      {channel: CHANNEL, type: 'run-finished', runId: 1}
    ],
    run
  );
  expect(readPlannedSignatures(run).get('a')).toBe('a0');

  run = applyAll(
    [
      started(0),
      {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['left old', 'right old']},
      finishedWithState([], []),
      {channel: CHANNEL, type: 'run-finished', runId: 0}
    ],
    run
  );
  expect(projectTextValues(run.cells.get('a')?.text).get('left')).toEqual(['left old']);
  expect(run.lastRunSignatureByCell.get('a')).toBe('a0');
  run = retainRunSources(run, new Set([1]));
  expect(run.sourcesByRun.has(0)).toBe(false);
  expect(run.signaturesByRun.has(0)).toBe(false);
});

test.each(['first', 'replacement'] as const)(
  'a skipped %s run recovers with its checked expression order after completion',
  scenario => {
    const original = {expressions: ['left', 'right']};
    const replacement = {expressions: ['right', 'left']};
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

test("an earlier completion preserves a later queued request's expression order", () => {
  const original = {expressions: ['left', 'right']};
  const replacement = {expressions: ['right', 'left']};
  let run = prepareRunSources(NO_RUN, 0, new Map([['a', original]]));
  run = prepareRunSources(run, 1, new Map([['a', original]]));
  run = prepareRunSources(run, 2, new Map([['a', replacement]]));
  run = applyRuntimeMessage(run, {channel: CHANNEL, type: 'run-finished', runId: 1});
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
});

test.each(['failed', 'skipped'] as const)(
  'a %s replacement retains the last complete text and its own expression order',
  outcome => {
    const original = {expressions: ['left', 'right']};
    const replacement = {expressions: ['right', 'left']};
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
    expect(run.cells.get('a')?.text?.expressions).toEqual(original.expressions);
    expect(projectTextValues(run.cells.get('a')?.text).get('left')).toEqual(['left kept']);
    expect(projectTextValues(run.cells.get('a')?.text).get('right')).toEqual(['right kept']);
  }
);

test("a rerun, as a clock's tick makes, keeps the last run's log and page text until its own run ends", () => {
  const first = applyAll([
    started(0),
    {channel: CHANNEL, type: 'cell-log', name: 'a', entries: [{level: 'log', text: 'first'}], omitted: 0},
    {channel: CHANNEL, type: 'cell-legend', name: 'a', entries: [{ink: 'blue', label: 'water'}]},
    {channel: CHANNEL, type: 'cell-readout', name: 'a', text: 'Sirius'},
    {channel: CHANNEL, type: 'cell-caption', name: 'a', text: 'The brightest stars'},
    finished(0, [])
  ]);

  const rerunning = applyAll(
    [started(1), {channel: CHANNEL, type: 'cell-readout', name: 'a', text: 'Vega'}],
    first
  );
  const rerun = applyAll([finished(1, [])], rerunning);
  const moved = applyAll([{channel: CHANNEL, type: 'cell-readout', name: 'a', text: 'Deneb'}], rerun);

  expect(rerunning.cells.get('a')).toMatchObject({
    status: 'running',
    logs: [{text: 'first'}],
    legend: [{label: 'water'}],
    readout: 'Sirius',
    caption: 'The brightest stars'
  });
  expect(rerun.cells.get('a')).toMatchObject({logs: [], legend: [], readout: 'Vega', caption: undefined});
  expect(moved.cells.get('a')?.readout).toBe('Deneb');
});

test('a cell kept out of a run for an error above waits on it with its last output, until a run reaches it', () => {
  const display = {kind: 'svg', markup: '<svg></svg>'} as const;
  const ran = applyRuntimeMessage(NO_RUN, {
    channel: CHANNEL,
    type: 'cell-finished',
    runId: 0,
    name: 'reader',
    durationMs: 1,
    exports: [],
    controls: [],
    display
  });

  const held = holdForErrors(ran, new Map([['reader', 'stars']]));
  const reached = applyRuntimeMessage(held, {
    channel: CHANNEL,
    type: 'cell-started',
    runId: 1,
    name: 'reader'
  });
  const skipped = applyRuntimeMessage(held, {
    channel: CHANNEL,
    type: 'cell-skipped',
    runId: 1,
    name: 'reader',
    blockedBy: 'other'
  });

  expect(held.cells.get('reader')).toMatchObject({status: 'finished', display, waitingOn: 'stars'});
  expect(reached.cells.get('reader')?.waitingOn).toBeUndefined();
  expect(skipped.cells.get('reader')).toMatchObject({display, waitingOn: undefined, blockedBy: 'other'});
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

test('a failed replacement retains the last successful exports as earlier output', () => {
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
    started(1),
    {
      channel: CHANNEL,
      type: 'cell-log',
      name: 'a',
      entries: [{level: 'warn', text: 'Failure detail'}],
      omitted: 0
    },
    {channel: CHANNEL, type: 'cell-failed', runId: 1, name: 'a', durationMs: 1, error: 'Boom'}
  ]);

  expect(run.cells.get('a')).toMatchObject({
    status: 'failed',
    exports: [{name: 'answer', preview: '42'}],
    completedRevision: 1,
    logs: [{level: 'warn', text: 'Failure detail'}],
    error: 'Boom'
  });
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

test('a skip behind an imported notebook names the imported cell that failed, and a skip behind a cell names that cell', () => {
  const light = 'typerion:_/hash/examples/stars/light';
  const exportsCell = 'typerion:_/hash/examples/stars/exports';
  const entry = 'typerion:_/hash/examples/stars/__entry';
  const spellings = new Map([
    [light, 'typerion:examples/stars/light'],
    [exportsCell, 'typerion:examples/stars/exports'],
    [entry, 'typerion:examples/stars']
  ]);
  const prepared = prepareRunSources(NO_RUN, 1, new Map(), spellings);

  const run = applyAll(
    [
      {channel: CHANNEL, type: 'cell-failed', runId: 1, name: light, durationMs: 1, error: 'Boom'},
      {channel: CHANNEL, type: 'cell-skipped', runId: 1, name: exportsCell, blockedBy: light},
      {channel: CHANNEL, type: 'cell-skipped', runId: 1, name: entry, blockedBy: exportsCell},
      {channel: CHANNEL, type: 'cell-skipped', runId: 1, name: 'reader', blockedBy: entry},
      {channel: CHANNEL, type: 'cell-skipped', runId: 1, name: 'chart', blockedBy: 'reader'}
    ],
    prepared
  );

  expect(run.cells.get('reader')?.blockedBy).toBe('typerion:examples/stars/light');
  expect(run.cells.get('chart')?.blockedBy).toBe('reader');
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

describe('a move on a recorded control before its live run', () => {
  test.each(EARLY_MOVES)(
    'keeps the reader’s $control.kind through the live run that draws its default',
    ({control, moved, snapshot}) => {
      const recorded = recordCell([control]);

      const live = applyRuntimeMessage(
        sendControlValue(recorded, 'a', control.id, moved),
        finishedWithState([control], [snapshot])
      );

      expect(live.cells.get('a')?.controls).toEqual([applyControlValue(control, moved)]);
      expect(live.sent.get(`a#${control.id}`)).toEqual(moved);
    }
  );

  test('keeps the last of two moves on one control', () => {
    const recorded = recordCell([SLIDER]);
    const twice = sendControlValue(sendControlValue(recorded, 'a', 0, 2), 'a', 0, 3);

    const live = applyRuntimeMessage(twice, finishedWithState([SLIDER], [SLIDER_SNAPSHOT]));

    expect(live.cells.get('a')?.controls).toEqual([{...SLIDER, value: 3}]);
  });

  test('rebinds an early chart range to its first live chart and sends it only once', () => {
    const pick = [
      {kind: 'categories', categories: Array.from({length: 15}, (_, index) => 2002 + index)}
    ] as const;
    const moved = sendControlValue(recordCell([YEARS]), 'a', 0, {bindingId: YEARS.bindingId, pick});
    const control = {...YEARS, bindingId: 'live-years'};
    const snapshot: ControlSnapshot = {
      kind: 'chartPick',
      id: 0,
      label: 'Years',
      exportName: 'years',
      value: {bindingId: control.bindingId, pick: control.value}
    };
    const message = finishedWithState([control], [snapshot]);

    const live = applyRuntimeMessage(moved, message);
    const value = {bindingId: control.bindingId, pick};

    expect(live.cells.get('a')?.controls).toEqual([{...control, value: pick}]);
    expect(live.cells.get('a')?.controlState).toEqual([{...snapshot, value}]);
    expect(listMovesToSend(moved, live, message)).toEqual([{cellName: 'a', controlId: 0, value}]);
    const acknowledged = applyRuntimeMessage(
      live,
      finishedWithState([{...control, value: pick}], [{...snapshot, value}])
    );
    expect(acknowledged.sent.has('a#0')).toBe(false);
    expect(listMovesToSend(live, acknowledged, message)).toEqual([]);
  });

  test('drops an early chart range the live chart no longer contains', () => {
    const moved = sendControlValue(recordCell([YEARS]), 'a', 0, {
      bindingId: YEARS.bindingId,
      pick: [{kind: 'categories', categories: [2002, 2016]}]
    });
    const control = {
      ...YEARS,
      bindingId: 'live-years',
      axes: [{...YEARS.axes[0]!, categories: [2025, 2026]}]
    };
    const message = finishedWithState([control], []);
    const live = applyRuntimeMessage(moved, message);

    expect(live.cells.get('a')?.controls).toEqual([control]);
    expect(listMovesToSend(moved, live, message)).toEqual([]);
  });

  test('drops a move whose control the live run no longer makes, and shows the live controls', () => {
    const recorded = recordCell([SLIDER]);
    const moved = sendControlValue(recorded, 'a', 0, 3);

    const live = applyRuntimeMessage(moved, finishedWithState([], []));

    expect(live.cells.get('a')?.controls).toEqual([]);
    expect(live.sent.has('a#0')).toBe(false);
  });

  test('a move made before any run is sent once the first live run has made its control', () => {
    const moved = sendControlValue(recordCell([SLIDER]), 'a', 0, 3);
    const message = finishedWithState([SLIDER], [SLIDER_SNAPSHOT]);

    expect(listMovesToSend(moved, applyRuntimeMessage(moved, message), message)).toEqual([
      {cellName: 'a', controlId: 0, value: 3}
    ]);
  });

  test('a move made after a restart, before the new runtime has run the cell, is sent once it has', () => {
    // A restart leaves the cells as they were drawn, so the new runtime's first run meets the same move.
    const restarted = {
      ...sendControlValue(recordCell([SLIDER]), 'a', 0, 2),
      lastRunSignatureByCell: new Map()
    };
    const message = finishedWithState([SLIDER], [SLIDER_SNAPSHOT]);

    expect(listMovesToSend(restarted, applyRuntimeMessage(restarted, message), message)).toEqual([
      {cellName: 'a', controlId: 0, value: 2}
    ]);
  });

  test('a move during a second live run is the runtime’s already, so none is sent again', () => {
    const live = applyRuntimeMessage(recordCell([SLIDER]), finishedWithState([SLIDER], [SLIDER_SNAPSHOT]));
    const moved = sendControlValue(live, 'a', 0, 3);
    const message = finishedWithState([SLIDER], [SLIDER_SNAPSHOT]);

    expect(listMovesToSend(moved, applyRuntimeMessage(moved, message), message)).toEqual([]);
  });

  test.each([
    {case: 'a different label at the same id and kind', live: [{...SLIDER, label: 'Speed'}]},
    {case: 'two unlabelled controls that swap places', live: SWAPPED}
  ])('a move whose control became another one, as with $case, is neither drawn nor sent', ({live}) => {
    const recorded = live === SWAPPED ? recordCell(UNSWAPPED) : recordCell([SLIDER]);
    const moved = sendControlValue(recorded, 'a', 0, live === SWAPPED ? 'typed' : 3);
    const message = finishedWithState(
      live,
      live.map(control => readEarlyMove(control, 0).snapshot)
    );

    const after = applyRuntimeMessage(moved, message);

    expect(after.cells.get('a')?.controls).toEqual(live);
    expect(after.sent.has('a#0')).toBe(false);
    expect(listMovesToSend(moved, after, message)).toEqual([]);
  });

  test.each([
    {case: 'the same order', live: UNSWAPPED_BY_EXPORT, isKept: true},
    {case: 'their places swapped', live: SWAPPED_BY_EXPORT, isKept: false}
  ])('a move on an unlabelled control, named by its export, follows it in $case', ({live, isKept}) => {
    const moved = sendControlValue(recordCell(UNSWAPPED), 'a', 0, 'typed');
    const message = finishedWithState(UNLABELLED, live);

    const after = applyRuntimeMessage(moved, message);

    expect(after.sent.has('a#0')).toBe(isKept);
    expect(listMovesToSend(moved, after, message)).toEqual(
      isKept ? [{cellName: 'a', controlId: 0, value: 'typed'}] : []
    );
  });

  test('a move stays drawn through a failure without controls, and is sent once at the next finish', () => {
    const moved = sendControlValue(recordCell([SLIDER]), 'a', 0, 3);
    const failure: RuntimeMessage = {
      channel: CHANNEL,
      type: 'cell-failed',
      runId: 1,
      name: 'a',
      durationMs: 1,
      error: 'Boom'
    };
    const finish = finishedWithState([SLIDER], [SLIDER_SNAPSHOT]);

    const failed = applyRuntimeMessage(moved, failure);
    const finished = applyRuntimeMessage(failed, finish);
    const again = applyRuntimeMessage(finished, finish);

    expect(failed.cells.get('a')?.controls).toEqual([{...SLIDER, value: 3}]);
    expect(listMovesToSend(moved, failed, failure)).toEqual([]);
    expect(listMovesToSend(failed, finished, finish)).toEqual([{cellName: 'a', controlId: 0, value: 3}]);
    expect(listMovesToSend(finished, again, finish)).toEqual([]);
  });

  test('a move no runtime could take names its cell, which a reader has reached by moving it', () => {
    const moved = holdUnsentMove(sendControlValue(recordCell([SLIDER]), 'a', 0, 3), 'a', 0);

    expect([...listUnsentMoveCells(moved)]).toEqual(['a']);
    expect([...listUnsentMoveCells(recordCell([SLIDER]))]).toEqual([]);
  });

  test('a skip, as when a cell above fails, takes the controls away, and the move with them', () => {
    const moved = holdUnsentMove(sendControlValue(recordCell([SLIDER]), 'a', 0, 3), 'a', 0);
    const skip: RuntimeMessage = {
      channel: CHANNEL,
      type: 'cell-skipped',
      runId: 1,
      name: 'a',
      blockedBy: 'origin'
    };
    const finish = finishedWithState([SLIDER], [SLIDER_SNAPSHOT]);

    const skipped = applyRuntimeMessage(moved, skip);
    const finished = applyRuntimeMessage(skipped, finish);

    expect(skipped.cells.get('a')?.controls).toEqual([]);
    expect(finished.cells.get('a')?.controls).toEqual([SLIDER]);
    expect(listMovesToSend(skipped, finished, finish)).toEqual([]);
  });

  test('a move on a live control while the runtime restarts is sent once the restarted run has made it', () => {
    const live = applyRuntimeMessage(NO_RUN, finishedWithState([SLIDER], [SLIDER_SNAPSHOT]));
    const moved = holdUnsentMove(sendControlValue(live, 'a', 0, 3), 'a', 0);
    const restarted = finishedWithState([SLIDER], [SLIDER_SNAPSHOT]);

    const after = applyRuntimeMessage(moved, restarted);
    const next = applyRuntimeMessage(after, restarted);

    expect(after.cells.get('a')?.controls).toEqual([{...SLIDER, value: 3}]);
    expect(listMovesToSend(moved, after, restarted)).toEqual([{cellName: 'a', controlId: 0, value: 3}]);
    expect(listMovesToSend(after, next, restarted)).toEqual([]);
  });

  test('a move the live control can’t take is not sent', () => {
    const moved = sendControlValue(recordCell([SLIDER]), 'a', 0, 3);
    const message = finishedWithState([{...SLIDER, max: 2}], [SLIDER_SNAPSHOT]);

    expect(listMovesToSend(moved, applyRuntimeMessage(moved, message), message)).toEqual([]);
  });

  test('drops a move the live control can’t take, and shows its own value', () => {
    const recorded = recordCell([SLIDER]);
    const moved = sendControlValue(recorded, 'a', 0, 3);
    const narrower = {...SLIDER, max: 2};

    const live = applyRuntimeMessage(moved, finishedWithState([narrower], [SLIDER_SNAPSHOT]));

    expect(live.cells.get('a')?.controls).toEqual([narrower]);
    expect(live.sent.has('a#0')).toBe(false);
  });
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

test.each(['read', 'unread'] as const)(
  'file recovery keeps live keyed choices when the other reordered body is %s',
  async otherBody => {
    const firstChoice = {key: 'first-choice', revision: 1, files: [new File(['alpha'], 'notes.txt')]};
    const secondChoice = {key: 'second-choice', revision: 1, files: [new File(['bravo'], 'notes.txt')]};
    const first: ControlSnapshot = {
      kind: 'file',
      id: 0,
      label: undefined,
      exportName: 'first',
      value: firstChoice
    };
    const second: ControlSnapshot = {
      kind: 'file',
      id: 1,
      label: undefined,
      exportName: 'second',
      value: secondChoice
    };
    const firstControl: ControlDescriptor = {
      kind: 'file',
      id: 0,
      label: 'first',
      accept: [],
      count: 'one',
      ...describeFileChoice(firstChoice)
    };
    const secondControl: ControlDescriptor = {
      kind: 'file',
      id: 1,
      label: 'second',
      accept: [],
      count: 'one',
      ...describeFileChoice(secondChoice)
    };
    const initial = applyAll([finishedWithState([firstControl, secondControl], [first, second])]);
    const bodyState: readonly ControlSnapshot[] = [
      {...second, id: 0, value: otherBody === 'read' ? firstChoice : secondChoice},
      {...first, id: 1, value: secondChoice}
    ];
    const recovered = applyRuntimeMessage(
      initial,
      finishedWithState(
        [
          {...secondControl, id: 0},
          {...firstControl, id: 1}
        ],
        bodyState
      )
    );
    const snapshots = recovered.cells.get('a')?.controlState ?? [];
    const firstSaved = readFileSnapshotValue(snapshots, 'first');
    const secondSaved = readFileSnapshotValue(snapshots, 'second');
    expect(await firstSaved.files[0]?.text()).toBe('alpha');
    expect(await secondSaved.files[0]?.text()).toBe('bravo');
    expect(firstSaved.key).toBe(firstChoice.key);
    expect(secondSaved.key).toBe(secondChoice.key);
    expect(await readFileSnapshotValue(bodyState, 'first').files[0]?.text()).toBe('bravo');
  }
);

test.each(['accept', 'count'] as const)(
  'reader-file: an incompatible pending choice cannot replace an empty current field after %s changes',
  mode => {
    const empty = {key: 'pending-choice', revision: 0, files: []};
    const snapshot: ControlSnapshot = {
      kind: 'file',
      id: 0,
      label: undefined,
      exportName: 'picked',
      value: empty
    };
    const original: Extract<ControlDescriptor, {kind: 'file'}> = {
      kind: 'file',
      id: 0,
      label: 'picked',
      accept: mode === 'accept' ? ['.txt'] : [],
      count: mode === 'count' ? 'several' : 'one',
      ...describeFileChoice(empty)
    };
    const initial = applyRuntimeMessage(NO_RUN, finishedWithState([original], [snapshot]));
    const files =
      mode === 'accept'
        ? [new File(['notes'], 'notes.txt')]
        : [new File(['first'], 'first.csv'), new File(['second'], 'second.csv')];
    const pending = sendControlValue(initial, 'a', 0, {...empty, revision: 1, files});
    const current: ControlDescriptor = {
      ...original,
      accept: ['.csv'],
      count: 'one'
    };
    const refused = applyRuntimeMessage(pending, finishedWithState([current], [snapshot]));
    expect(refused.cells.get('a')?.controls[0]).toMatchObject({kind: 'file', value: []});
    expect(readFileSnapshotValue(refused.cells.get('a')?.controlState ?? [], 'picked').files).toEqual([]);
    expect(refused.sent.has('a#0')).toBe(false);
  }
);

test('reader-file: a compatible pending choice waits for actual runtime acceptance', async () => {
  const empty = {key: 'pending-choice', revision: 0, files: []};
  const snapshot: ControlSnapshot = {
    kind: 'file',
    id: 0,
    label: undefined,
    exportName: 'picked',
    value: empty
  };
  const original: Extract<ControlDescriptor, {kind: 'file'}> = {
    kind: 'file',
    id: 0,
    label: 'picked',
    accept: [],
    count: 'one',
    ...describeFileChoice(empty)
  };
  const initial = applyRuntimeMessage(NO_RUN, finishedWithState([original], [snapshot]));
  const chosen = {...empty, revision: 1, files: [new File(['new csv bytes'], 'valid.csv')]};
  const pending = sendControlValue(initial, 'a', 0, chosen);
  const current = {...original, accept: ['.csv']};
  const unacknowledged = applyRuntimeMessage(pending, finishedWithState([current], [snapshot]));
  expect(unacknowledged.cells.get('a')?.controls[0]).toMatchObject({
    kind: 'file',
    value: [{name: 'valid.csv'}]
  });
  expect(
    await readFileSnapshotValue(unacknowledged.cells.get('a')?.controlState ?? [], 'picked').files[0]?.text()
  ).toBe('new csv bytes');
  expect(unacknowledged.sent.has('a#0')).toBe(true);
  const accepted = applyRuntimeMessage(unacknowledged, {
    channel: CHANNEL,
    type: 'control-changed',
    name: 'a',
    controlId: 0,
    value: chosen
  });
  expect(accepted.sent.has('a#0')).toBe(false);
  expect(
    await readFileSnapshotValue(accepted.cells.get('a')?.controlState ?? [], 'picked').files[0]?.text()
  ).toBe('new csv bytes');
});

describe('held manifest sources', () => {
  test('a first delayed text result uses its manifest after completion and after replacement', () => {
    let run = prepareRunSources(NO_RUN, 0, new Map([['a', {expressions: ['left']}]]));
    run = applyAll(
      [
        {channel: CHANNEL, type: 'run-finished', runId: 0},
        started(0),
        {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['first result']}
      ],
      run
    );
    expect(projectTextValues(run.cells.get('a')?.text)).toEqual(new Map([['left', ['first result']]]));

    run = prepareRunSources(run, 1, new Map([['a', {expressions: ['right']}]]));
    run = applyAll(
      [
        {channel: CHANNEL, type: 'run-finished', runId: 0},
        {channel: CHANNEL, type: 'run-finished', runId: 1},
        started(1),
        {channel: CHANNEL, type: 'cell-text', name: 'a', values: ['replacement result']}
      ],
      run
    );
    expect(projectTextValues(run.cells.get('a')?.text)).toEqual(new Map([['right', ['replacement result']]]));
    run = retainRunSources(run, new Set([1]));
    expect(run.sourcesByRun.has(0)).toBe(false);
  });

  test('a completed admission stops preparing without losing delayed source manifests', () => {
    const pending = prepareRunSources(prepareRunSources(NO_RUN, 1, new Map()), 2, new Map());
    const readPreparing = (run: NotebookRun): boolean =>
      deriveDraftReadiness(
        {
          revision: 0,
          settled: undefined,
          preparing: false,
          frameKey: 0,
          admission: {
            revision: 0,
            frameKey: 0,
            runId: 2,
            scope: 'all',
            signatureByCell: new Map(),
            previous: NO_RUN.cells
          }
        },
        run,
        0,
        {kind: 'checked', errorCount: 0}
      ).run.isPreparing;
    const earlier = applyRuntimeMessage(pending, {channel: CHANNEL, type: 'run-finished', runId: 1});
    expect(readPreparing(earlier)).toBe(true);
    const completed = applyRuntimeMessage(earlier, {channel: CHANNEL, type: 'run-finished', runId: 2});
    expect(readPreparing(completed)).toBe(false);
    expect(completed.sourcesByRun.has(2)).toBe(true);
  });
});

describe('retained execution signatures', () => {
  test('only queued and successfully finished bodies satisfy later requests', () => {
    const first = prepareRunSignatures(
      NO_RUN,
      0,
      new Map([
        ['a', 'a1'],
        ['b', 'b1']
      ]),
      ['a']
    );
    expect(readPlannedSignatures(first)).toEqual(new Map([['a', 'a1']]));
    expect(first.lastRunSignatureByCell.size).toBe(0);
    const finished = applyRuntimeMessage(first, finishedWithState([], []));
    const next = prepareRunSignatures(
      finished,
      1,
      new Map([
        ['a', 'a2'],
        ['b', 'b1']
      ]),
      ['b']
    );
    expect(readPlannedSignatures(next)).toEqual(
      new Map([
        ['a', 'a1'],
        ['b', 'b1']
      ])
    );
    const completed = applyRuntimeMessage(next, {...finishedWithState([], []), runId: 1, name: 'b'});
    expect(completed.lastRunSignatureByCell).toEqual(
      new Map([
        ['a', 'a1'],
        ['b', 'b1']
      ])
    );
  });

  test.each(['cell-failed', 'cell-skipped'] as const)(
    '%s retries its inputs while a later queued body still supersedes an earlier completion',
    type => {
      const first = prepareRunSignatures(NO_RUN, 0, new Map([['a', 'old']]), ['a']);
      const queued = prepareRunSignatures(first, 1, new Map([['a', 'new']]), ['a']);
      const admitted = applyRuntimeMessage(queued, {channel: CHANNEL, type: 'run-finished', runId: 0});
      const earlier = applyRuntimeMessage(admitted, finishedWithState([], []));
      expect(earlier.lastRunSignatureByCell.get('a')).toBe('old');
      expect(readPlannedSignatures(earlier).get('a')).toBe('new');
      const message: RuntimeMessage =
        type === 'cell-failed'
          ? {channel: CHANNEL, type, runId: 1, name: 'a', durationMs: 1, error: 'Failed'}
          : {channel: CHANNEL, type, runId: 1, name: 'a', blockedBy: 'input'};
      const failed = applyRuntimeMessage(earlier, message);
      expect(readPlannedSignatures(failed).has('a')).toBe(false);
    }
  );

  test('completion drops queued claims but keeps the manifest for a held body starting later', () => {
    const pending = prepareRunSignatures(NO_RUN, 0, new Map([['a', 'held']]), ['a']);
    const admitted = applyRuntimeMessage(pending, {channel: CHANNEL, type: 'run-finished', runId: 0});
    expect(readPlannedSignatures(admitted).has('a')).toBe(false);
    const reached = applyRuntimeMessage(admitted, finishedWithState([], []));
    expect(reached.lastRunSignatureByCell.get('a')).toBe('held');
    const replaced = prepareRunSignatures(reached, 1, new Map([['a', 'changed']]), []);
    const empty = applyRuntimeMessage(replaced, {channel: CHANNEL, type: 'run-finished', runId: 1});
    expect(empty.lastRunSignatureByCell.get('a')).toBe('held');
  });
});

/*
 * Helpers.
 */

function readFileSnapshotValue(
  snapshots: readonly ControlSnapshot[],
  exportName: string
): Extract<ControlValue, {readonly files: readonly File[]}> {
  const value = snapshots.find(snapshot => snapshot.exportName === exportName)?.value;
  if (typeof value !== 'object' || !('files' in value)) {
    throw new Error(`The recovery snapshot lost its chosen files for ${exportName}.`);
  }
  return value;
}

function finishedWithState(
  controls: readonly ControlDescriptor[],
  controlState: readonly ControlSnapshot[]
): Extract<RuntimeMessage, {readonly type: 'cell-finished'}> {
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

function finished(
  runId: number,
  controls: readonly ControlDescriptor[]
): Extract<RuntimeMessage, {readonly type: 'cell-finished'}> {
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

/** A run with one finished cell `a` as a record draws it: its controls, and no live state behind them. */
function recordCell(controls: readonly ControlDescriptor[]): NotebookRun {
  return {...NO_RUN, cells: new Map([['a', {...IDLE_RUN, status: 'finished', controls}]])};
}

/** An early move on `control`, whose live run reports the control's own value as its snapshot. */
function readEarlyMove(control: ControlDescriptor, moved: ControlValue): (typeof EARLY_MOVES)[number] {
  if (!('value' in control) || control.kind === 'file' || control.kind === 'chartPick') {
    throw new Error(`An early move test has no plain value for a ${control.kind} control.`);
  }
  return {
    control,
    moved,
    snapshot: {
      kind: control.kind,
      id: control.id,
      label: control.label,
      exportName: undefined,
      value: control.value
    }
  };
}
