import * as v from 'valibot';
import {describe, expect, test} from 'vite-plus/test';

import {createFirstRenderCapture} from '#/recordingCapture.ts';
import type {FirstRenderCapture} from '#/recordingCapture.ts';
import {MAX_FRAME_HEIGHT} from '#/schemas/limits.ts';
import {RUNTIME_CHANNEL, runtimeMessageSchema} from '#/schemas/messages.ts';
import type {RuntimeMessage} from '#/schemas/messages.ts';
import {MAX_LOG_ENTRIES} from '#/schemas/outputValues.ts';
import type {RecordedCellSizing, RecordedViewIdentity} from '#/schemas/recording.ts';

/*
 * Types.
 */

type WithoutChannel<T> = T extends {channel: string} ? Omit<T, 'channel'> : never;

type RuntimeEvent = WithoutChannel<RuntimeMessage>;

/*
 * Constants.
 */

const RUN_ID = 7;
const NOTEBOOK_HASH = 'a'.repeat(64);
const FRAME_CSS_HASH = 'b'.repeat(64);

/*
 * Tests.
 */

describe('createFirstRenderCapture', () => {
  test('freezes the first terminal through reactive reruns that reuse the selected run', () => {
    const capture = createCapture(['view', 'later']);
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'view'});
    send(capture, {type: 'cell-log', name: 'view', entries: [{level: 'info', text: 'initial'}], omitted: 0});
    send(capture, {type: 'cell-text', name: 'view', values: ['old']});
    send(capture, {type: 'cell-text', name: 'view', values: ['first terminal']});
    send(capture, {type: 'cell-legend', name: 'view', entries: [{ink: 'blue', label: 'old'}]});
    send(capture, {type: 'cell-legend', name: 'view', entries: [{ink: 'blue', label: 'observed'}]});
    send(capture, {type: 'cell-readout', name: 'view', text: 'Sirius'});
    send(capture, {type: 'cell-caption', name: 'view', text: 'The brightest stars'});
    send(capture, {
      ...finished('view'),
      exports: [{name: 'answer', preview: '1'}],
      controls: [{kind: 'toggle', id: 0, label: undefined, value: true}],
      display: {kind: 'svg', markup: '<svg><text>First</text></svg>'}
    });
    send(capture, {type: 'run-finished', runId: RUN_ID});
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'view'});
    send(capture, {type: 'cell-log', name: 'view', entries: [{level: 'error', text: 'later'}], omitted: 9});
    send(capture, {type: 'cell-text', name: 'view', values: ['later']});
    send(capture, {type: 'cell-legend', name: 'view', entries: []});
    send(capture, {type: 'cell-readout', name: 'view', text: 'Vega'});
    send(capture, {type: 'control-changed', name: 'view', controlId: 0, value: false});
    send(capture, {type: 'exports-changed', name: 'view', exports: [{name: 'answer', preview: '2'}]});
    send(capture, {...finished('view'), display: {kind: 'svg', markup: '<svg/>'}});
    send(capture, {type: 'cell-failed', runId: RUN_ID, name: 'view', durationMs: 2, error: 'later'});
    send(capture, {type: 'cell-skipped', runId: RUN_ID, name: 'view', blockedBy: 'later'});
    send(capture, finished('later'));

    const snapshot = capture.finish();
    expect(snapshot.cells.get('view')).toMatchObject({
      status: 'finished',
      exports: [{name: 'answer', preview: '1'}],
      controls: [{kind: 'toggle', value: true}],
      display: {kind: 'svg', markup: '<svg><text>First</text></svg>'},
      text: ['first terminal'],
      legend: [{ink: 'blue', label: 'observed'}],
      readout: 'Sirius',
      caption: 'The brightest stars',
      logs: [{level: 'info', text: 'initial'}],
      omittedLogs: 0
    });
    expect(snapshot.omitted).toEqual([]);
    expect(snapshot.cells.get('later')?.status).toBe('finished');
  });

  test('filters runs and names and accepts untagged output only after a selected-run start', () => {
    const capture = createCapture(['kept', 'held']);
    send(capture, {type: 'cell-started', runId: RUN_ID - 1, name: 'kept'});
    send(capture, {type: 'cell-log', name: 'kept', entries: [{level: 'log', text: 'old run'}], omitted: 5});
    send(capture, {type: 'cell-text', name: 'kept', values: ['old run']});
    send(capture, {type: 'cell-legend', name: 'kept', entries: [{ink: 'blue', label: 'old run'}]});
    send(capture, {...finished('kept'), runId: RUN_ID - 1});
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'unknown'});
    send(capture, finished('unknown'));
    send(capture, {
      type: 'cell-log',
      name: 'unknown',
      entries: [{level: 'log', text: 'unknown'}],
      omitted: 3
    });
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'kept'});
    send(capture, {type: 'cell-started', runId: RUN_ID - 1, name: 'kept'});
    send(capture, {type: 'cell-log', name: 'kept', entries: [{level: 'log', text: 'selected'}], omitted: 0});
    send(capture, {...finished('kept'), runId: RUN_ID + 1});
    send(capture, finished('kept'));
    send(capture, {type: 'run-finished', runId: RUN_ID});

    const snapshot = capture.finish();
    expect(Array.from(snapshot.cells.keys())).toEqual(['kept']);
    expect(snapshot.cells.get('kept')).toMatchObject({
      logs: [{level: 'log', text: 'selected'}],
      omittedLogs: 0
    });
    expect(snapshot.cells.get('kept')?.text).toBeUndefined();
    expect(snapshot.cells.get('kept')?.legend).toBeUndefined();
    expect(snapshot.omitted).toEqual(['held']);
  });

  test('retains logs only since the latest start and counts wire omissions and ring evictions', () => {
    const capture = createCapture(['logs']);
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'logs'});
    send(capture, {
      type: 'cell-log',
      name: 'logs',
      entries: [{level: 'log', text: 'discarded'}],
      omitted: 100
    });
    send(capture, {type: 'cell-text', name: 'logs', values: ['discarded']});
    send(capture, {type: 'cell-legend', name: 'logs', entries: [{ink: 'blue', label: 'discarded'}]});
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'logs'});
    send(capture, {
      type: 'cell-log',
      name: 'logs',
      entries: Array.from({length: MAX_LOG_ENTRIES}, (_, index) => ({
        level: 'log' as const,
        text: String(index)
      })),
      omitted: 8
    });
    for (const index of [0, 1, 2]) {
      send(capture, {
        type: 'cell-log',
        name: 'logs',
        entries: [{level: 'info', text: `tail ${index}`}],
        omitted: 2
      });
    }
    send(capture, {type: 'cell-log', name: 'logs', entries: [], omitted: 4});
    send(capture, finished('logs'));

    const cell = capture.finish().cells.get('logs');
    expect(cell?.logs).toHaveLength(MAX_LOG_ENTRIES);
    expect(cell?.logs[0]).toEqual({level: 'log', text: '3'});
    expect(cell?.logs.slice(-3)).toEqual([
      {level: 'info', text: 'tail 0'},
      {level: 'info', text: 'tail 1'},
      {level: 'info', text: 'tail 2'}
    ]);
    expect(cell?.omittedLogs).toBe(8 + 6 + 4 + 3);
    expect(cell?.text).toBeUndefined();
    expect(cell?.legend).toBeUndefined();
  });

  test('keeps direct first failure and skip outcomes without inventing startup output', () => {
    const capture = createCapture(['failed', 'skipped', 'waiting', 'dependent']);
    send(capture, {type: 'cell-failed', runId: RUN_ID, name: 'failed', durationMs: 0, error: 'body failed'});
    send(capture, finished('failed'));
    send(capture, {type: 'cell-skipped', runId: RUN_ID, name: 'skipped', blockedBy: 'failed'});
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'skipped'});
    send(capture, finished('skipped'));
    send(capture, {
      type: 'cell-failed',
      runId: RUN_ID,
      name: 'waiting',
      durationMs: 0,
      error: 'Choose a file',
      waitingForFile: 'upload',
      controls: []
    });
    send(capture, {
      type: 'cell-skipped',
      runId: RUN_ID,
      name: 'dependent',
      blockedBy: 'waiting',
      waitingForFile: 'upload'
    });

    const cells = capture.finish().cells;
    expect(cells.get('failed')).toMatchObject({
      status: 'failed',
      error: 'body failed',
      logs: [],
      omittedLogs: 0
    });
    expect(cells.get('failed')?.text).toBeUndefined();
    expect(cells.get('skipped')).toMatchObject({status: 'skipped', blockedBy: 'failed', logs: []});
    expect(cells.get('waiting')).toMatchObject({status: 'failed', waitingForFile: 'upload', controls: []});
    expect(cells.get('dependent')).toMatchObject({
      status: 'skipped',
      blockedBy: 'waiting',
      waitingForFile: 'upload'
    });
  });

  test('distinguishes missing failed controls from an explicit undefined or empty list', () => {
    const capture = createCapture(['missing', 'undefined', 'empty']);
    for (const name of ['missing', 'undefined', 'empty']) {
      send(capture, {type: 'cell-started', runId: RUN_ID, name});
    }
    send(capture, {type: 'cell-failed', runId: RUN_ID, name: 'missing', durationMs: 0, error: 'missing'});
    send(capture, {
      type: 'cell-failed',
      runId: RUN_ID,
      name: 'undefined',
      durationMs: 0,
      error: 'undefined',
      controls: undefined
    });
    send(capture, {
      type: 'cell-failed',
      runId: RUN_ID,
      name: 'empty',
      durationMs: 0,
      error: 'empty',
      controls: []
    });

    const cells = capture.finish().cells;
    expect(Object.hasOwn(cells.get('missing') ?? {}, 'controls')).toBe(false);
    expect(Object.hasOwn(cells.get('undefined') ?? {}, 'controls')).toBe(true);
    expect(cells.get('undefined')).toHaveProperty('controls', undefined);
    expect(cells.get('empty')).toHaveProperty('controls', []);
  });

  test('emits declared-name order and explicit omissions instead of unfinished cells', () => {
    const capture = createCapture(['first', 'running', 'last', 'held']);
    send(capture, finished('last'));
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'running'});
    send(capture, {type: 'cell-text', name: 'running', values: ['not terminal']});
    send(capture, finished('first'));
    send(capture, {type: 'run-finished', runId: RUN_ID});

    const snapshot = capture.finish();
    expect(Array.from(snapshot.cells.keys())).toEqual(['first', 'last']);
    expect(snapshot.omitted).toEqual(['running', 'held']);
  });

  test('names a cell that started and never ended as stuck, apart from one that never started', () => {
    const capture = createCapture(['done', 'spin', 'waits']);
    send(capture, finished('done'));
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'spin'});

    const snapshot = capture.finish();
    expect(Array.from(snapshot.cells.keys())).toEqual(['done']);
    expect(snapshot.omitted).toEqual(['spin', 'waits']);
    expect(snapshot.stuck).toEqual(['spin']);
  });

  test('leaves out each cell running when asked, and every cell skipped behind one', () => {
    const capture = createCapture(['before', 'fetch', 'beside', 'skipped', 'behind', 'after']);
    send(capture, finished('before'));
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'fetch'});
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'beside'});
    capture.leaveOutRunning();
    send(capture, {type: 'cell-failed', runId: RUN_ID, name: 'fetch', durationMs: 1, error: 'Refused.'});
    send(capture, finished('beside'));
    send(capture, {type: 'cell-skipped', runId: RUN_ID, name: 'skipped', blockedBy: 'fetch'});
    send(capture, {type: 'cell-skipped', runId: RUN_ID, name: 'behind', blockedBy: 'skipped'});
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'after'});
    send(capture, finished('after'));

    const snapshot = capture.finish();
    expect(Array.from(snapshot.cells.keys())).toEqual(['before', 'after']);
    expect(snapshot.omitted).toEqual(['fetch', 'beside', 'skipped', 'behind']);
    expect(snapshot.stuck).toEqual([]);
  });

  test('drops sizing measured for a cell it leaves out', () => {
    const capture = createCapture(['done', 'spin']);
    send(capture, finished('done'));
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'spin'});
    const sizing = {view: [{fromWidth: 0, height: 20, slope: 0}]};

    const snapshot = capture.finish(new Map([['spin', sizing]]));
    expect(snapshot.omitted).toEqual(['spin']);
    expect(snapshot.cells.has('spin')).toBe(false);
  });

  test('only expected visible cells need terminal snapshots, while hidden results are retained', () => {
    const capture = createFirstRenderCapture({
      runId: RUN_ID,
      identity: {
        notebookHash: NOTEBOOK_HASH,
        frameCssHash: FRAME_CSS_HASH,
        cellNames: new Set(['intro', 'hidden', 'definitions', 'chart']),
        expectedCellNames: new Set(['definitions', 'chart'])
      }
    });
    send(capture, finished('hidden'));
    send(capture, finished('definitions'));
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'chart'});
    const snapshot = capture.finish();
    expect(snapshot.omitted).toEqual(['chart']);
    expect(snapshot.stuck).toEqual(['chart']);
    expect([...snapshot.cells.keys()]).toEqual(['hidden', 'definitions']);
  });

  test('static prose and hidden running cells need no terminal snapshots', () => {
    const capture = createFirstRenderCapture({
      runId: RUN_ID,
      identity: {
        notebookHash: NOTEBOOK_HASH,
        frameCssHash: FRAME_CSS_HASH,
        cellNames: new Set(['intro', 'hidden']),
        expectedCellNames: new Set()
      }
    });
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'hidden'});
    expect(capture.finish()).toMatchObject({omitted: [], stuck: []});
  });

  test('accepts an empty manifest but closes clearly when a nonempty capture has no terminals', () => {
    expect(createCapture([]).finish()).toMatchObject({version: 2, omitted: []});
    expect(createCapture([]).finish().cells.size).toBe(0);

    const capture = createCapture(['pending']);
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'pending'});
    send(capture, {type: 'run-finished', runId: RUN_ID});
    expect(() => capture.finish()).toThrow('no terminal cells');
    send(capture, finished('pending'));
    expect(() => capture.finish()).toThrow('already closed');
    capture.dispose();
    capture.dispose();
  });

  test('copies source identity and expected names and retires observation after finish or dispose', () => {
    const names = new Set(['original']);
    const identity = {notebookHash: NOTEBOOK_HASH, frameCssHash: FRAME_CSS_HASH, cellNames: names};
    const capture = createFirstRenderCapture({runId: RUN_ID, identity});
    names.clear();
    names.add('replacement');
    identity.notebookHash = 'c'.repeat(64);
    identity.frameCssHash = 'd'.repeat(64);
    send(capture, finished('replacement'));
    send(capture, finished('original'));
    const snapshot = capture.finish();
    send(capture, {type: 'cell-failed', runId: RUN_ID, name: 'original', durationMs: 0, error: 'late'});
    capture.dispose();
    capture.dispose();
    expect(snapshot.notebookHash).toBe(NOTEBOOK_HASH);
    expect(snapshot.frameCssHash).toBe(FRAME_CSS_HASH);
    expect(Array.from(snapshot.cells.keys())).toEqual(['original']);
    expect(snapshot.cells.get('original')?.status).toBe('finished');
    expect(() => capture.finish()).toThrow('already closed');

    const disposed = createCapture(['original']);
    send(disposed, finished('original'));
    disposed.dispose();
    disposed.dispose();
    send(disposed, finished('original'));
    expect(() => disposed.finish()).toThrow('already closed');
  });

  test('projects visible file state without checkpoints and strips retained chart and table authority', () => {
    const capture = createCapture(['chart', 'table', 'failed']);
    const file = new File(['private contents'], 'notes.txt', {type: 'text/plain'});
    send(capture, {
      ...finished('chart'),
      controls: [
        {
          kind: 'file',
          id: 0,
          label: 'Notes',
          accept: ['.txt'],
          count: 'one',
          key: 'live-choice',
          revision: 3,
          value: [{name: file.name, size: file.size, type: file.type}]
        }
      ],
      controlState: [
        {
          kind: 'file',
          id: 0,
          label: 'Recovery notes',
          exportName: 'picked',
          value: {files: [file], key: 'recovery-choice', revision: 9}
        }
      ],
      display: {
        kind: 'svg',
        markup: '<svg><path/></svg>',
        chartId: 42,
        zoom: {
          box: {left: 0, top: 0, width: 100, height: 50},
          x: {kind: 'continuous', domain: [0, 10], range: [0, 100], scale: 'linear'},
          isZoomed: false
        }
      }
    });
    send(capture, {
      ...finished('table'),
      display: {
        kind: 'table',
        tableId: 73,
        columns: [{name: 'answer', align: 'end'}],
        rows: [['42']],
        rowCount: 100,
        selection: {mode: 'many', key: 'answer'},
        pageRowIds: ['row-42']
      }
    });
    send(capture, {
      type: 'cell-failed',
      runId: RUN_ID,
      name: 'failed',
      durationMs: 0,
      error: 'Choose notes',
      waitingForFile: 'upload',
      controls: [
        {
          kind: 'file',
          id: 0,
          label: 'Actual failed input',
          accept: ['.txt'],
          count: 'one',
          key: 'failed-live-choice',
          revision: 4,
          value: []
        }
      ],
      controlState: [
        {
          kind: 'file',
          id: 0,
          label: 'Recovery notes',
          exportName: 'picked',
          value: {files: [file], key: 'recovery-choice', revision: 9}
        }
      ]
    });

    const cells = capture.finish().cells;
    const chart = cells.get('chart');
    expect(chart).toMatchObject({
      controls: [
        {
          kind: 'file',
          id: 0,
          label: 'Notes',
          accept: ['.txt'],
          count: 'one',
          value: [{name: 'notes.txt', size: 16, type: 'text/plain'}]
        }
      ],
      display: {kind: 'svg', markup: '<svg><path/></svg>'}
    });
    expect(chart).not.toHaveProperty('controlState');
    if (chart?.status !== 'finished') {
      throw new Error('Expected a captured chart.');
    }
    expect(chart.controls[0]).not.toHaveProperty('key');
    expect(chart.controls[0]).not.toHaveProperty('revision');
    expect(chart.display).not.toHaveProperty('chartId');
    expect(chart.display).not.toHaveProperty('zoom');
    expect(cells.get('table')).toMatchObject({
      display: {
        kind: 'table',
        columns: [{name: 'answer', align: 'end'}],
        rows: [['42']],
        rowCount: 100,
        selection: {mode: 'many', key: 'answer'},
        pageRowIds: ['row-42']
      }
    });
    const table = cells.get('table');
    if (table?.status !== 'finished') {
      throw new Error('Expected a captured table.');
    }
    expect(table.display).not.toHaveProperty('tableId');
    const failed = cells.get('failed');
    expect(failed).toMatchObject({
      status: 'failed',
      waitingForFile: 'upload',
      controls: [{kind: 'file', label: 'Actual failed input', value: []}]
    });
    expect(failed).not.toHaveProperty('controlState');
    if (failed?.status !== 'failed') {
      throw new Error('Expected a captured failure.');
    }
    expect(failed.controls?.[0]).not.toHaveProperty('key');
    expect(failed.controls?.[0]).not.toHaveProperty('revision');
    expect(JSON.stringify(Array.from(cells))).not.toContain('private contents');
    expect(JSON.stringify(Array.from(cells))).not.toContain('recovery-choice');
  });

  test('owns terminal payloads rather than retaining mutable message arrays', () => {
    const capture = createCapture(['owned']);
    const log = v.parse(runtimeMessageSchema, {
      channel: RUNTIME_CHANNEL,
      type: 'cell-log',
      name: 'owned',
      entries: [{level: 'log', text: 'before'}],
      omitted: 0
    });
    const terminal = v.parse(runtimeMessageSchema, {
      channel: RUNTIME_CHANNEL,
      ...finished('owned'),
      exports: [{name: 'x', preview: 'before'}],
      controls: [{kind: 'file', id: 0, accept: ['.txt'], count: 'one', key: 'live', revision: 0, value: []}],
      display: {
        kind: 'table',
        tableId: 1,
        columns: [{name: 'x', align: 'start'}],
        rows: [['before']],
        rowCount: 1
      }
    });
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'owned'});
    capture.observe(log);
    if (log.type !== 'cell-log' || terminal.type !== 'cell-finished' || terminal.display?.kind !== 'table') {
      throw new Error('Expected typed log and table fixtures.');
    }
    const entry = log.entries[0];
    if (entry !== undefined) {
      entry.text = 'mutated log';
    }
    capture.observe(terminal);
    terminal.exports[0] = {name: 'x', preview: 'mutated export'};
    const control = terminal.controls[0];
    if (control?.kind === 'file') {
      control.accept[0] = '.csv';
    }
    terminal.display.rows[0] = ['mutated table'];
    const cell = capture.finish().cells.get('owned');
    expect(cell).toMatchObject({
      logs: [{level: 'log', text: 'before'}],
      exports: [{name: 'x', preview: 'before'}],
      controls: [{accept: ['.txt']}],
      display: {rows: [['before']]}
    });
  });

  test('attaches only validated actual sizing for terminal cells and captured displays', () => {
    const capture = createCapture(['view', 'figure']);
    send(capture, finished('view'));
    send(capture, {...finished('figure'), display: {kind: 'vega-lite', specJson: '{"mark":"point"}'}});
    const piece = {fromWidth: 320, height: 100, slope: 0.5};
    const snapshot = capture.finish(
      new Map<string, RecordedCellSizing>([
        ['view', {view: [piece, {fromWidth: 640, height: 260, slope: 0}]}],
        ['figure', {display: [{fromWidth: 0, height: MAX_FRAME_HEIGHT, slope: 0}]}]
      ])
    );
    piece.height = 200;
    expect(snapshot.cells.get('view')?.sizing).toEqual({
      view: [
        {fromWidth: 320, height: 100, slope: 0.5},
        {fromWidth: 640, height: 260, slope: 0}
      ]
    });
    expect(snapshot.cells.get('figure')?.sizing).toEqual({
      display: [{fromWidth: 0, height: MAX_FRAME_HEIGHT, slope: 0}]
    });
  });

  test.each([
    ['unknown name', 'unknown', {view: [{fromWidth: 0, height: 20, slope: 0}]}],
    ['missing display', 'done', {display: [{fromWidth: 0, height: 20, slope: 0}]}],
    ['empty sizing', 'done', {}],
    ['no pieces', 'done', {view: []}],
    [
      'too many pieces',
      'done',
      {view: Array.from({length: 17}, (_, index) => ({fromWidth: index * 10, height: 20, slope: 0}))}
    ],
    ['text for a number', 'done', {view: [{fromWidth: 0, height: '20px', slope: 0}]}],
    ['an extra key', 'done', {view: [{fromWidth: 0, height: 20, slope: 0, selector: 'body'}]}],
    ['negative height', 'done', {view: [{fromWidth: 0, height: -1, slope: 0}]}],
    ['excess height', 'done', {view: [{fromWidth: 0, height: MAX_FRAME_HEIGHT + 1, slope: 0}]}],
    ['nonfinite measurement', 'done', {view: [{fromWidth: 0, height: Infinity, slope: 0}]}],
    ['a width past any screen', 'done', {view: [{fromWidth: 1e9, height: 20, slope: 0}]}],
    ['a steep slope', 'done', {view: [{fromWidth: 0, height: 20, slope: 1e6}]}],
    ['a slope that runs past a frame', 'done', {view: [{fromWidth: 0, height: 20, slope: 9}]}],
    ['a slope that runs below zero', 'done', {view: [{fromWidth: 0, height: 20, slope: -1}]}],
    [
      'pieces out of order',
      'done',
      {
        view: [
          {fromWidth: 640, height: 20, slope: 0},
          {fromWidth: 320, height: 20, slope: 0}
        ]
      }
    ]
  ] as const)('rejects %s sizing and retires the capture', (_label, name, sizing) => {
    const capture = createCapture(['done', 'pending']);
    send(capture, finished('done'));
    send(capture, {type: 'cell-started', runId: RUN_ID, name: 'pending'});
    expect(() => capture.finish(new Map([[name, sizing as unknown as RecordedCellSizing]]))).toThrow();
    expect(() => capture.finish()).toThrow('already closed');
  });
});

/*
 * Helpers.
 */

function createCapture(cellNames: readonly string[]): FirstRenderCapture {
  const identity: RecordedViewIdentity = {
    notebookHash: NOTEBOOK_HASH,
    frameCssHash: FRAME_CSS_HASH,
    cellNames: new Set(cellNames)
  };
  return createFirstRenderCapture({runId: RUN_ID, identity});
}

function finished(name: string): Extract<RuntimeEvent, {type: 'cell-finished'}> {
  return {type: 'cell-finished', runId: RUN_ID, name, durationMs: 1, exports: [], controls: []};
}

function send(capture: FirstRenderCapture, event: RuntimeEvent): void {
  capture.observe(v.parse(runtimeMessageSchema, {channel: RUNTIME_CHANNEL, ...event}));
}
