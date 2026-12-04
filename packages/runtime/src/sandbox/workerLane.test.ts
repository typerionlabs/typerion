import {describe, expect, test, vi} from 'vite-plus/test';

import {prepareReaderFileInputs} from '#/sandbox/readerFiles.ts';
import {signal, untrack} from '#/sandbox/signals.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';
import {createWorkerLane, readLaneInputs} from '#/sandbox/workerLane.ts';
import type {LaneNotebookFiles, LaneRunRequest} from '#/sandbox/workerLane.ts';
import {MAX_TABLE_COLUMNS} from '#/schemas/tables.ts';

/*
 * Types.
 */

type TransportGraph = {
  readonly rows: readonly unknown[];
  readonly shared: unknown;
  readonly lookup: ReadonlyMap<unknown, unknown>;
  readonly values: ReadonlySet<unknown>;
  self: unknown;
};

/** What one post to a fake Worker carried of the notebook's files. */
type FilePost = {
  readonly worker: number;
  readonly named: readonly (readonly [string, string])[];
  readonly isTransferred: boolean;
};

type NativeAtomicFixture = {
  readonly values: Readonly<Record<string, unknown>>;
  readonly baseline: Readonly<Record<string, unknown>>;
  readonly atomicBaselines: Readonly<Record<string, object>>;
  readonly refusedAtoms: readonly {readonly name: string; readonly value: object}[];
};

/*
 * Constants.
 */

/** A run among no notebook files, in the root notebook's folder. */
const NO_NOTEBOOK_FILES: LaneNotebookFiles = {folder: '/notebook', listed: {}, named: []};

const SHA_256 = 'a'.repeat(64);

/**
 * A Worker whose cell code reports packages for the run it answers, for another cell by name, and for
 * a run that isn't the one it answers, before it finishes.
 */
const REPORTING_WORKER = `
self.addEventListener('message', event => {
  const id = event.data.value.id;
  const installed = {glue: {version: '1.8.1', sha256: '${SHA_256}', needs: []}};
  const post = value => self.postMessage({value, columns: new Map()});
  post({type: 'packages', cellName: 'other', installed});
  post({type: 'packages', id: id + 1, installed});
  post({type: 'packages', id, installed, bytes: 5120});
  post({type: 'finished', id, exports: {}, code: {}});
});
`;

const OWNED_EXPORTS_WORKER = `
self.addEventListener('message', event => {
  const request = event.data.value;
  const names = ['__proto__', 'constructor', 'prototype', 'ordinary'];
  const exports = Object.fromEntries(names.map((name, index) => [name, index + 1]));
  const code = Object.fromEntries(names.map(name => [name, 'function']));
  if (request.source === 'invalid-name') {
    exports['bad-name'] = 0;
  }
  if (request.source === 'invalid-code') {
    code.__proto__ = 42;
  }
  self.postMessage({value: {type: 'finished', id: request.id, exports, code}, columns: new Map()});
});
`;

const FIGURE_BACKING_WORKER = `
self.addEventListener('message', event => {
  const request = event.data.value;
  const table = {rows: [{day: 'Mon', rain: 3}, {day: 'Tue', rain: 1.25}]};
  if (request.source !== 'chart') {
    table.selection = {mode: 'one'};
  }
  const reply = {type: 'finished', id: request.id, exports: {}, code: {}, table};
  if (request.source !== 'table') {
    reply.display = {
      kind: 'vega-lite',
      specJson: JSON.stringify({
        data: {values: table.rows},
        mark: 'bar',
        encoding: {x: {field: 'day', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}}
      })
    };
  }
  self.postMessage({value: reply, columns: new Map()});
});
`;

const CHART_PICK_WORKER = `
self.addEventListener('message', event => {
  const request = event.data.value;
  if (request.type !== undefined) return;
  const display = {
    kind: 'plotly', figureJson: JSON.stringify({data: [{x: [1, 2]}]}), plotlyVersion: '3.0.0'
  };
  const reply = {
    type: request.source === 'failed' ? 'failed' : 'finished',
    id: request.id, fileControls: [],
    valueControls: [{kind: 'chartPick', id: 0, options: {pick: 'point'},
      source: {kind: 'plotly', traces: [{rowCount: 2, xField: 'x'}]}}],
    display, table: {rows: [{x: 1}, {x: 2}]}
  };
  if (request.source === 'failed') {
    Object.assign(reply, {error: 'after capture', isFatal: false});
  } else {
    Object.assign(reply, {exports: {}, code: {}});
  }
  if (request.source === 'missing') delete reply.table;
  if (request.source === 'foreign') display.pick = {
    controlId: 0, bindingId: 'worker-owned', channels: ['point'],
    axes: [{kind: 'point', channel: 'point', title: 'Point'}]
  };
  self.postMessage({value: reply, columns: new Map()});
});
`;

/*
 * Tests.
 */

describe('createWorkerLane', () => {
  test('hands a new Worker its runtime files port before its first run, and a lane without one nothing', async () => {
    const startLane = (openRuntimeFilesPort: (() => MessagePort) | undefined) => {
      const worker = {postMessage: vi.fn(), addEventListener: vi.fn(), terminate: vi.fn()};
      const lane = createWorkerLane(
        {
          startWorker: () => worker as unknown as Worker,
          disposal: 'terminate',
          languageName: 'Test',
          sharedNamePattern: /^\w+$/,
          packageEcosystem: undefined,
          openRuntimeFilesPort
        },
        {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
      );
      void lane.run({
        cellName: 'reader',
        generation: 0,
        modulePath: 'cell.reader',
        source: '',
        inputs: {},
        livePaths: [],
        languageInput: {language: 'python', packages: undefined},
        notebookFiles: NO_NOTEBOOK_FILES,
        pins: {}
      });
      return worker;
    };
    const {port1, port2} = new MessageChannel();
    const withPort = startLane(() => port1);
    const withoutPort = startLane(undefined);
    await vi.waitFor(() => expect(withoutPort.postMessage).toHaveBeenCalled());
    await vi.waitFor(() => expect(withPort.postMessage).toHaveBeenCalledTimes(2));

    expect(withPort.postMessage.mock.calls[0]).toEqual([
      {value: {type: 'runtime-files', port: port1}, columns: new Map()},
      [port1]
    ]);
    expect(withoutPort.postMessage.mock.calls.map(([transport]) => transport.value.type)).toEqual([
      undefined
    ]);
    port1.close();
    port2.close();
  });

  test('takes packages only from a lane that installs them, for the run its Worker is answering', async () => {
    const reported: unknown[] = [];
    const startLane = (packageEcosystem: 'cran' | undefined) =>
      createWorkerLane(
        {
          startWorker: () =>
            new Worker(URL.createObjectURL(new Blob([REPORTING_WORKER], {type: 'text/javascript'}))),
          disposal: 'terminate',
          languageName: 'Test',
          sharedNamePattern: /^\w+$/,
          packageEcosystem
        },
        {
          onLog: () => undefined,
          onPackages: (...report) => reported.push(report),
          onEnd: () => undefined
        }
      );
    const request = {
      cellName: 'reader',
      generation: 0,
      modulePath: 'cell.reader',
      source: '',
      inputs: {},
      livePaths: [],
      languageInput: {language: 'python' as const, packages: undefined},
      notebookFiles: NO_NOTEBOOK_FILES,
      pins: {}
    };

    await startLane(undefined).run(request);
    expect(reported).toEqual([]);
    await startLane('cran').run(request);
    expect(reported).toEqual([
      ['reader', 0, 'cran', {glue: {version: '1.8.1', sha256: SHA_256, needs: []}}, 5120]
    ]);
  });

  test('admits Vega-Lite backing without granting a chart table selection authority', async () => {
    const workerUrl = URL.createObjectURL(new Blob([FIGURE_BACKING_WORKER], {type: 'text/javascript'}));
    const worker = new Worker(workerUrl);
    const lane = createWorkerLane(
      {
        startWorker: () => worker,
        disposal: 'terminate',
        languageName: 'Test',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined
      },
      {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
    );
    const request = {
      cellName: 'reader',
      generation: 0,
      modulePath: 'cell.reader',
      source: 'chart',
      inputs: {},
      livePaths: [],
      languageInput: {language: 'python' as const, packages: undefined},
      notebookFiles: NO_NOTEBOOK_FILES,
      pins: {}
    };
    try {
      expect(await lane.run(request)).toMatchObject({
        kind: 'finished',
        display: {kind: 'vega-lite'},
        table: {
          rows: [
            {day: 'Mon', rain: 3},
            {day: 'Tue', rain: 1.25}
          ]
        }
      });
      expect(await lane.run({...request, source: 'table'})).toMatchObject({
        kind: 'finished',
        table: {selection: {mode: 'one'}}
      });
      expect(await lane.run({...request, source: 'bound-chart'})).toMatchObject({kind: 'failed'});
    } finally {
      worker.terminate();
      URL.revokeObjectURL(workerUrl);
    }
  });

  test('admits only complete native chart sources without granting worker binding authority', async () => {
    const workerUrl = URL.createObjectURL(new Blob([CHART_PICK_WORKER], {type: 'text/javascript'}));
    const worker = new Worker(workerUrl);
    const lane = createWorkerLane(
      {
        startWorker: () => worker,
        disposal: 'terminate',
        languageName: 'Test',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined
      },
      {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
    );
    const request = {
      cellName: 'chart',
      generation: 0,
      modulePath: 'cell.chart',
      source: 'valid',
      inputs: {},
      livePaths: [],
      languageInput: {language: 'python' as const, packages: undefined},
      notebookFiles: NO_NOTEBOOK_FILES,
      pins: {}
    };
    try {
      for (const source of ['valid', 'failed']) {
        const result = await lane.run({...request, source});
        expect(result).toMatchObject({
          kind: source === 'valid' ? 'finished' : 'failed',
          chart: {table: {rows: [{x: 1}, {x: 2}]}},
          valueControls: [{kind: 'chartPick', id: 0}]
        });
      }
      for (const source of ['missing', 'foreign']) {
        const result = await lane.run({...request, source});
        expect(result).toMatchObject({kind: 'failed', error: expect.stringContaining("runtime can't read")});
        expect(result.chart).toBeUndefined();
        expect(result.valueControls).toBeUndefined();
      }
    } finally {
      worker.terminate();
      URL.revokeObjectURL(workerUrl);
    }
  });

  test('retains only a pristine preloaded worker through package adoption', async () => {
    const workers = new Set<Worker>();
    const lane = createWorkerLane(
      {
        startWorker: () => {
          const worker = new Worker(new URL('./laneWorker.fixture.ts', import.meta.url), {type: 'module'});
          workers.add(worker);
          return worker;
        },
        disposal: 'terminate',
        languageName: 'Test',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined,
        chartRedraw: 'supported'
      },
      {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
    );
    const request = {
      cellName: 'reader',
      generation: 0,
      modulePath: 'cell.reader',
      source: 'count',
      inputs: {},
      livePaths: [],
      languageInput: {language: 'python' as const, packages: undefined},
      notebookFiles: NO_NOTEBOOK_FILES,
      pins: {}
    };
    try {
      lane.preload();
      lane.preload();
      lane.reset();
      expect(await lane.run(request)).toMatchObject({kind: 'finished', exports: {runs: 1}});
      expect(workers.size).toBe(1);

      lane.reset();
      lane.preload();
      const queued = lane.run(request);
      lane.reset();
      expect(await queued).toMatchObject({kind: 'finished', exports: {runs: 1}});
      expect(workers.size).toBe(3);

      lane.reset();
      lane.preload();
      lane.reset();
      lane.reset();
      expect(await lane.run(request)).toMatchObject({kind: 'finished', exports: {runs: 1}});
      expect(workers.size).toBe(4);
    } finally {
      lane.dispose();
      for (const worker of workers) {
        worker.terminate();
      }
    }
  });

  test('fails owed work immediately while the old Worker closes, then starts queued work with fresh state', async () => {
    const {lane, workers, entered, disposed, onEnd, request, dispose} = createLaneFixture();
    try {
      expect(await lane.run(request)).toMatchObject({kind: 'finished', exports: {runs: 1}});
      const held = lane.run({...request, source: 'park'});
      await entered;
      const queued = lane.run({...request, cellName: 'next', modulePath: 'cell.next'});

      expect(lane.stop('held')).toBe(true);
      expect(onEnd).toHaveBeenCalledExactlyOnceWith('held');
      expect(await held).toMatchObject({kind: 'failed'});
      await disposed;
      expect(await queued).toMatchObject({kind: 'finished', exports: {runs: 1}});
      expect(workers.size).toBe(2);
    } finally {
      dispose();
    }
  });

  test('retires queued work without executing it or cancelling a later incarnation', async () => {
    const {lane, entered, disposed, request, dispose} = createLaneFixture();
    try {
      const held = lane.run({...request, source: 'park'});
      await entered;
      const retired = lane.run({...request, cellName: 'gone', modulePath: 'cell.gone'});
      const kept = lane.run({...request, cellName: 'kept', modulePath: 'cell.kept'});

      lane.dropCell('gone', 'cell.gone');
      expect(lane.stop('held')).toBe(true);
      expect(await held).toMatchObject({kind: 'failed'});
      await disposed;
      expect(await retired).toMatchObject({kind: 'failed'});
      expect(await kept).toMatchObject({kind: 'finished', exports: {runs: 1}});
      expect(
        await lane.run({...request, cellName: 'gone', modulePath: 'cell.gone', generation: 1})
      ).toMatchObject({kind: 'finished', exports: {runs: 2}});
    } finally {
      dispose();
    }
  });

  test('keeps nested schema through both worker boundaries without exposing metadata as values', async () => {
    const rows = attachTableColumns([], [{name: 'day', type: 'date', hasBlank: false}]);
    const shared = {rows};
    const graph: TransportGraph = {
      rows,
      shared,
      lookup: new Map([[shared, rows]]),
      values: new Set([shared, rows]),
      self: undefined
    };
    graph.self = graph;
    const worker = new Worker(new URL('./laneWorker.fixture.ts', import.meta.url), {type: 'module'});
    const logs = new Map<number, string>();
    const ended = new Set<string | undefined>();
    const lane = createWorkerLane(
      {
        startWorker: () => worker,
        disposal: 'terminate',
        languageName: 'Test',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined
      },
      {
        onLog: (_cellName, generation, entries) => {
          logs.set(generation, entries[0]?.text ?? '');
        },
        onPackages: () => undefined,
        onEnd: cellName => {
          ended.add(cellName);
        }
      }
    );
    try {
      const inputs = readLaneInputs(
        {'cell.source': {language: 'typescript', values: {nested: graph}, code: {}}},
        'Test'
      );
      const request = {
        cellName: 'reader',
        generation: 0,
        modulePath: 'cell.reader',
        source: '',
        inputs,
        livePaths: [],
        languageInput: {language: 'python' as const, packages: undefined},
        notebookFiles: NO_NOTEBOOK_FILES,
        pins: {}
      };
      const result = await lane.run(request);
      if (result.kind !== 'finished') {
        throw new Error(result.error);
      }
      const nested = result.exports.nested;
      assertGraphRows(nested);
      assertGraphContainers(nested);
      const returned = nested.rows;
      expect(readTableColumns(returned)).toEqual([{name: 'day', type: 'date', hasBlank: false}]);
      expect(Object.keys(returned)).toEqual([]);
      expect(Object.keys(rows)).toEqual([]);
      expect(result.exports.rows).toBe(returned);
      expect(nested.self).toBe(nested);
      expect(nested.lookup.get(nested.shared)).toBe(returned);
      expect(nested.values.has(returned)).toBe(true);
      expect(nested.values.has(nested.shared)).toBe(true);
      lane.dropCell('reader', 'cell.reader');
      expect(await lane.run({...request, generation: 1, source: 'fail'})).toMatchObject({kind: 'failed'});
      const recovered = await lane.run({...request, generation: 2});
      if (recovered.kind !== 'finished') {
        throw new Error(recovered.error);
      }
      expect(recovered.exports.dropped).toEqual([
        {type: 'drop-cell', cellName: 'reader', modulePath: 'cell.reader', generation: 0}
      ]);
      expect(logs.get(0)).toBe('ran');
      expect(logs.get(2)).toBe('ran');
      expect(ended.size).toBe(0);
      expect(await lane.run({...request, generation: 3, inputs: {}})).toMatchObject({kind: 'failed'});
      expect(ended.has('reader')).toBe(true);
    } finally {
      worker.terminate();
    }
  });

  test('retains every own export name without accepting malformed names or code', async () => {
    const url = URL.createObjectURL(new Blob([OWNED_EXPORTS_WORKER], {type: 'text/javascript'}));
    const worker = new Worker(url);
    const lane = createWorkerLane(
      {
        startWorker: () => worker,
        disposal: 'terminate',
        languageName: 'Test',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined
      },
      {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
    );
    const request = {
      cellName: 'reader',
      generation: 0,
      modulePath: 'cell.reader',
      source: '',
      inputs: {},
      livePaths: [],
      languageInput: {language: 'python' as const, packages: undefined},
      notebookFiles: NO_NOTEBOOK_FILES,
      pins: {}
    };
    try {
      expect(await lane.run({...request, source: 'invalid-name'})).toMatchObject({kind: 'failed'});
      expect(await lane.run({...request, source: 'invalid-code'})).toMatchObject({kind: 'failed'});
      const result = await lane.run(request);
      if (result.kind !== 'finished') {
        throw new Error(result.error);
      }
      const names = ['__proto__', 'constructor', 'prototype', 'ordinary'];
      expect(Object.keys(result.exports)).toEqual(names);
      expect(Object.keys(result.code)).toEqual(names);
      for (const [index, name] of names.entries()) {
        expect(result.exports[name]).toBe(index + 1);
        expect(result.code[name]).toBe('function');
      }
    } finally {
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  });

  test('fails an invalid metadata envelope by request ID without breaking the next run', async () => {
    const url = URL.createObjectURL(
      new Blob(
        [
          `
      self.addEventListener('message', event => {
        const request = event.data.value;
        if (request.source === 'bad-pick') {
          const reply = {type: 'finished', id: request.id, exports: {}, code: {}};
          self.postMessage({value: {reply, picks: [{target: {}, data: {kind: 'invalid'}}]}, columns: new Map()});
          return;
        }
        const columns = new Map();
        if (request.source === 'bad') {
          columns.set([], [{name: 'orphan', type: 'text', hasBlank: false}]);
        }
        self.postMessage({value: {type: 'finished', id: request.id, exports: {answer: 1}, code: {}}, columns});
      });
    `
        ],
        {type: 'text/javascript'}
      )
    );
    const worker = new Worker(url);
    const lane = createWorkerLane(
      {
        startWorker: () => worker,
        disposal: 'terminate',
        languageName: 'Test',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined
      },
      {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
    );
    const request = {
      cellName: 'reader',
      generation: 0,
      modulePath: 'cell.reader',
      source: 'bad',
      inputs: {},
      livePaths: [],
      languageInput: {language: 'python' as const, packages: undefined},
      notebookFiles: NO_NOTEBOOK_FILES,
      pins: {}
    };
    try {
      expect(await lane.run(request)).toMatchObject({
        kind: 'failed',
        error: expect.stringContaining("sent a result the runtime can't read")
      });
      const [badPick, next] = await Promise.all([
        lane.run({...request, source: 'bad-pick'}),
        lane.run({...request, source: 'good'})
      ]);
      expect(badPick).toMatchObject({
        kind: 'failed',
        error: expect.stringContaining("sent a result the runtime can't read")
      });
      expect(next).toEqual({
        kind: 'finished',
        exports: {answer: 1},
        code: {}
      });
    } finally {
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  });

  test('rejects oversized parser metadata as a cell failure without poisoning queued requests', async () => {
    const url = URL.createObjectURL(
      new Blob(
        [
          `
      const received = new Set();
      self.addEventListener('message', event => {
        const request = event.data.value;
        received.add(request.id);
        self.postMessage({
          value: {type: 'finished', id: request.id, exports: {received: received.size}, code: {}},
          columns: new Map()
        });
      });
    `
        ],
        {type: 'text/javascript'}
      )
    );
    const worker = new Worker(url);
    const lane = createWorkerLane(
      {
        startWorker: () => worker,
        disposal: 'terminate',
        languageName: 'Test',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined
      },
      {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
    );
    const rows = Object.assign([], {
      columns: Array.from({length: MAX_TABLE_COLUMNS + 1}, (_, index) => `c${index}`)
    });
    const request = {
      cellName: 'reader',
      generation: 0,
      modulePath: 'cell.reader',
      source: '',
      inputs: {},
      livePaths: [],
      languageInput: {language: 'python' as const, packages: undefined},
      notebookFiles: NO_NOTEBOOK_FILES,
      pins: {}
    };
    try {
      const failed = lane.run({
        ...request,
        inputs: {
          'cell.source': {language: 'typescript', values: {rows}, leftBehind: {}}
        }
      });
      const valid = lane.run(request);
      expect(await failed).toMatchObject({
        kind: 'failed',
        error: expect.stringContaining("parser column metadata isn't valid")
      });
      expect(await valid).toEqual({kind: 'finished', exports: {received: 1}, code: {}});
      expect(await lane.run(request)).toEqual({kind: 'finished', exports: {received: 2}, code: {}});
      expect(lane.stop('reader')).toBe(false);
    } finally {
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  });

  test('sends a named file once per Worker as a transferred copy, again after a run that failed before writing it, a restart, or a new pin', async () => {
    const {lane, posts} = createFileLane();
    const bytes = new TextEncoder().encode('Vega');
    const request = {
      cellName: 'reader',
      generation: 0,
      modulePath: 'cell.reader',
      source: '',
      inputs: {},
      livePaths: [],
      languageInput: {language: 'python' as const, packages: undefined},
      pins: {}
    };
    const stars = {
      folder: '/notebook',
      listed: {'data/stars.csv': SHA_256},
      named: [{path: 'data/stars.csv', bytes}]
    };
    const repinned = {
      ...stars,
      listed: {'data/stars.csv': 'b'.repeat(64)},
      named: [{path: 'data/stars.csv', bytes: new TextEncoder().encode('Deneb')}]
    };

    expect(await lane.run({...request, source: 'unsynced', notebookFiles: stars})).toMatchObject({
      kind: 'failed'
    });
    await lane.run({...request, notebookFiles: stars});
    await lane.run({...request, notebookFiles: stars});
    expect(await lane.run({...request, source: 'crash', notebookFiles: stars})).toMatchObject({
      kind: 'failed'
    });
    await lane.run({...request, notebookFiles: stars});
    await lane.run({...request, notebookFiles: repinned});
    await lane.run({...request, notebookFiles: repinned});

    expect(posts).toEqual([
      {worker: 0, named: [['data/stars.csv', 'Vega']], isTransferred: true},
      {worker: 0, named: [['data/stars.csv', 'Vega']], isTransferred: true},
      {worker: 0, named: [], isTransferred: false},
      {worker: 0, named: [], isTransferred: false},
      {worker: 1, named: [['data/stars.csv', 'Vega']], isTransferred: true},
      {worker: 1, named: [['data/stars.csv', 'Deneb']], isTransferred: true},
      {worker: 1, named: [], isTransferred: false}
    ]);
    expect(new TextDecoder().decode(bytes)).toBe('Vega');
  });
});

describe('readLaneInputs', () => {
  test('rejects lossy Lua projections before structured cloning', () => {
    const read = (value: unknown) =>
      readLaneInputs(
        {
          'cell.source': {language: 'typescript', values: {value}, code: {}}
        },
        'Lua'
      );
    const items = Object.assign([1], {extra: 'not an index'});
    expect(() => read(items)).toThrow(/value.*non-index property extra.*record/);
    expect(() =>
      read(
        new Map<number | string, string>([
          [1, 'first'],
          ['1', 'second']
        ])
      )
    ).toThrow(/value.*Map keys collide.*unique text keys/);
  });

  test("reads a signal's value, and leaves behind what can't cross, saying what it is and who reads it", () => {
    const count = signal(3);
    const inputs = untrack(() =>
      readLaneInputs(
        {
          'cell.typescript': {
            language: 'typescript',
            values: {count, when: new Date(0), double: (value: number) => value * 2, nodes: new WeakSet()},
            code: {}
          },
          'cell.r': {language: 'r', values: {total: 1}, code: {fit: 'lm'}}
        },
        'Python'
      )
    );
    const fromTypeScript = inputs['cell.typescript'];
    const fromR = inputs['cell.r'];

    expect(fromTypeScript).toEqual({
      language: 'typescript',
      values: {count: 3, when: new Date(0)},
      leftBehind: {
        double: 'a function, which only TypeScript cells can import',
        nodes: 'a value with no Python form, which only TypeScript cells can import'
      }
    });
    expect(fromR).toEqual({
      language: 'r',
      values: {total: 1},
      leftBehind: {fit: 'an R lm, which only R cells can import'}
    });
  });

  test('isolates a refused nested proxy while preserving table and file peers', () => {
    const refused = {
      nested: new Proxy(
        {},
        {
          ownKeys() {
            throw new Error('refused');
          }
        }
      )
    };
    const rows = attachTableColumns([{n: 1}], [{name: 'n', type: 'number', hasBlank: false}]);
    const file = new File(['ok'], 'ok.txt');
    const inputs = readLaneInputs(
      {'cell.source': {language: 'typescript', values: {refused, rows, file}, code: {}}},
      'Python'
    );
    const source = inputs['cell.source'];
    expect(source?.leftBehind).toEqual({refused: expect.any(String)});
    expect(source?.values.rows).toEqual([{n: 1}]);
    if (!Array.isArray(source?.values.rows)) {
      throw new Error('The table was not captured.');
    }
    expect(readTableColumns(source.values.rows)).toEqual([{name: 'n', type: 'number', hasBlank: false}]);
    expect(source?.values.file).toBeInstanceOf(File);
  });

  test('captures a successful run once, preserving cross-cell aliases and one accessor evaluation', () => {
    let reads = 0;
    let answer = 42;
    const shared = {
      get answer() {
        reads += 1;
        return answer;
      }
    };
    const clone = vi.spyOn(globalThis, 'structuredClone');
    try {
      const inputs = readLaneInputs(
        {
          'cell.first': {language: 'typescript', values: {shared}, code: {}},
          'cell.second': {
            language: 'typescript',
            values: {lookup: new Map([[7, shared]])},
            code: {}
          }
        },
        'Python'
      );
      expect(clone).toHaveBeenCalledTimes(1);
      expect(reads).toBe(1);
      answer = 99;
      const captured = inputs['cell.first']?.values.shared;
      expect(captured).toEqual({answer: 42});
      const lookup = inputs['cell.second']?.values.lookup;
      if (!(lookup instanceof Map)) {
        throw new Error('The native snapshot must preserve the imported Map.');
      }
      expect(lookup.get(7)).toBe(captured);
    } finally {
      clone.mockRestore();
    }
  });

  test('reader-file: native atomic exports discard File expandos without rejecting scalar peers', async () => {
    const seed = readLaneInputs(
      {
        'cell.source': {
          language: 'typescript',
          values: {attachment: new File(['x'], 'x.txt')},
          code: {}
        }
      },
      'Python'
    );
    const reference = prepareReaderFileInputs(seed, [], 'python').references[0];
    if (reference === undefined) {
      throw new Error('The captured ordinary File must receive a native reference.');
    }
    const fixture = await createNativeAtomicFixture(reference.file);

    const clone = vi.spyOn(globalThis, 'structuredClone');
    try {
      const inputs = readLaneInputs(
        {'cell.source': {language: 'typescript', values: fixture.values, code: {}}},
        'Python'
      );
      expect(clone).toHaveBeenCalledTimes(1);
      const captured = inputs['cell.source'];
      expect(captured?.leftBehind).toEqual({});
      expect(captured?.values.scalar).toBe(7);
      await assertNativeAtomicCapture(captured?.values, fixture);
      const transported = prepareReaderFileInputs(inputs, [], 'python');
      expect(transported.references).toHaveLength(1);
      expect(transported.references[0]?.key).toBe(reference.key);
      expect(transported.references[0]?.file).toBeInstanceOf(File);
      expect(transported.occurrences).toHaveLength(1);
      expect(transported.occurrences[0]).toMatchObject({kind: 'property', name: 'attachment'});
    } finally {
      clone.mockRestore();
    }
    await assertNativeAtomicRefusals(fixture);
  });

  test('reader-file: one captured File retains one reference across ordinary occurrences', async () => {
    const options = {type: 'application/octet-stream', lastModified: 1};
    const shared = new File([new Uint8Array([0, 255, 13])], 'notes.bin', options);
    const separate = new File([new Uint8Array([9, 0, 7])], 'notes.bin', options);
    const inputs = readLaneInputs(
      {
        'cell.first': {
          language: 'typescript',
          values: {first: shared, nested: {again: shared}},
          code: {}
        },
        'cell.second': {
          language: 'typescript',
          values: {list: [shared], separate},
          code: {}
        }
      },
      'Python'
    );
    const {references, occurrences} = prepareReaderFileInputs(inputs, [], 'python');
    expect(references).toHaveLength(2);
    const firstKey = occurrences.find(value => value.kind === 'property' && value.name === 'first')?.fileKey;
    const separateKey = occurrences.find(
      value => value.kind === 'property' && value.name === 'separate'
    )?.fileKey;
    if (firstKey === undefined || separateKey === undefined) {
      throw new Error('The native input did not retain its actual File property occurrences.');
    }
    expect(occurrences.find(value => value.kind === 'property' && value.name === 'again')?.fileKey).toBe(
      firstKey
    );
    expect(occurrences.find(value => value.kind === 'property' && value.name === '0')?.fileKey).toBe(
      firstKey
    );
    expect(separateKey).not.toBe(firstKey);
    const first = references.find(value => value.key === firstKey);
    const other = references.find(value => value.key === separateKey);
    if (first === undefined || other === undefined) {
      throw new Error('A captured occurrence has no genuine native File reference.');
    }
    expect(new Uint8Array(await first.file.arrayBuffer())).toEqual(new Uint8Array([0, 255, 13]));
    expect(new Uint8Array(await other.file.arrayBuffer())).toEqual(new Uint8Array([9, 0, 7]));
  });
});

/*
 * Helpers.
 */

async function createNativeAtomicFixture(attachment: File): Promise<NativeAtomicFixture> {
  class TaggedRecord {
    readonly [Symbol.toStringTag] = 'RegExp';
    readonly attachment = attachment;
  }
  const regexp = /x/g;
  regexp.lastIndex = 1;
  const imageData = new ImageData(new Uint8ClampedArray([5, 37, 129, 255, 211, 83, 17, 128]), 2, 1);
  const cryptoKey = await crypto.subtle.generateKey({name: 'AES-GCM', length: 128}, true, [
    'encrypt',
    'decrypt'
  ]);
  const atoms: Readonly<Record<string, object>> = {
    regexp: Object.assign(regexp, {attachment}),
    boxedNumber: Object.assign(Object(7), {attachment}),
    boxedBoolean: Object.assign(Object(true), {attachment}),
    boxedString: Object.assign(Object('x'), {attachment}),
    boxedBigInt: Object.assign(Object(7n), {attachment}),
    error: Object.assign(new Error('An atomic error.'), {attachment}),
    imageData: Object.assign(imageData, {attachment}),
    rect: Object.assign(new DOMRect(2, 3, 5, 7), {attachment}),
    cryptoKey: Object.assign(cryptoKey, {attachment})
  };
  const probes = Object.entries(atoms).map(([name, value]) => {
    try {
      return {name, value, baseline: structuredClone(value)};
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'DataCloneError') {
        throw error;
      }
      return {name, value, baseline: undefined};
    }
  });
  const accepted = probes.flatMap(({name, value, baseline}) =>
    baseline === undefined ? [] : [{name, value, baseline}]
  );
  const values = {
    scalar: 7,
    ...Object.fromEntries(accepted.map(({name, value}) => [name, value] as const)),
    ordinary: new TaggedRecord()
  };
  return {
    values,
    baseline: structuredClone(values),
    atomicBaselines: Object.fromEntries(accepted.map(({name, baseline}) => [name, baseline] as const)),
    refusedAtoms: probes.filter(({baseline}) => baseline === undefined)
  };
}

async function assertNativeAtomicCapture(
  captured: Readonly<Record<string, unknown>> | undefined,
  {baseline, atomicBaselines}: NativeAtomicFixture
) {
  if (captured === undefined) {
    throw new Error('The native capture lost its exports.');
  }
  expect(captured).toEqual(baseline);
  for (const [name, nativeAtom] of Object.entries(atomicBaselines)) {
    const atom = captured[name];
    if (typeof atom !== 'object' || atom === null) {
      throw new Error(`The native capture lost its ${name} export.`);
    }
    expect(Object.hasOwn(atom, 'attachment')).toBe(false);
    await assertNativeAtomicPayload(atom, nativeAtom);
  }
}

async function assertNativeAtomicPayload(captured: object, baseline: object) {
  if (baseline instanceof ImageData) {
    if (!(captured instanceof ImageData)) {
      throw new Error('The native capture lost its ImageData export.');
    }
    expect(captured.data).toEqual(baseline.data);
    expect(captured.width).toBe(baseline.width);
    expect(captured.height).toBe(baseline.height);
  }
  if (baseline instanceof DOMRect) {
    if (!(captured instanceof DOMRect)) {
      throw new Error('The native capture lost its DOMRect export.');
    }
    expect(captured.toJSON()).toEqual(baseline.toJSON());
  }
  if (baseline instanceof CryptoKey) {
    if (!(captured instanceof CryptoKey)) {
      throw new Error('The native capture lost its CryptoKey export.');
    }
    expect(new Uint8Array(await crypto.subtle.exportKey('raw', captured))).toEqual(
      new Uint8Array(await crypto.subtle.exportKey('raw', baseline))
    );
  }
}

async function assertNativeAtomicRefusals(fixture: NativeAtomicFixture) {
  for (const {name, value} of fixture.refusedAtoms) {
    const inputs = readLaneInputs(
      {'cell.source': {language: 'typescript', values: {...fixture.values, [name]: value}, code: {}}},
      'Python'
    );
    const captured = inputs['cell.source'];
    expect(captured?.leftBehind).toEqual({[name]: expect.any(String)});
    expect(captured?.values.scalar).toBe(7);
    expect(captured?.values).not.toHaveProperty(name);
    await assertNativeAtomicCapture(captured?.values, fixture);
  }
}

/** @sideEffect Starts fixture Workers lazily and records their lifecycle messages. */
/**
 * A lane whose Workers write each run's files and answer it, record what each post carried of the
 * notebook's files, and end on a cell whose source is `crash`. A cell whose source is `unsynced`
 * fails before its files are written, as one whose package won't install does.
 */
function createFileLane() {
  const posts: FilePost[] = [];
  const started = {count: 0};
  const startWorker = (): Worker => {
    const index = started.count;
    started.count += 1;
    const listeners = new Set<(event: MessageEvent) => void>();
    const reply = (value: unknown) => {
      queueMicrotask(() => {
        for (const listener of listeners) {
          listener(new MessageEvent('message', {data: {value, columns: new Map()}}));
        }
      });
    };
    const worker = {
      addEventListener: (type: string, listener: (event: MessageEvent) => void) => {
        if (type === 'message') {
          listeners.add(listener);
        }
      },
      postMessage: (transport: {readonly value: LaneRunRequest}, options?: StructuredSerializeOptions) => {
        const request = transport.value;
        const named = request.notebookFiles.named;
        posts.push({
          worker: index,
          named: named.map(file => [file.path, new TextDecoder().decode(file.bytes)] as const),
          isTransferred:
            named.length > 0 &&
            named.every((file, fileIndex) => options?.transfer?.[fileIndex] === file.bytes.buffer)
        });
        if (request.source === 'crash') {
          reply({type: 'fatal', error: 'The test Worker ended.'});
          return;
        }
        if (request.source === 'unsynced') {
          reply({type: 'failed', id: request.id, error: 'No package.', isFatal: false});
          return;
        }
        reply({type: 'synced', id: request.id});
        reply({type: 'finished', id: request.id, exports: {}, code: {}});
      },
      terminate: () => undefined
    };
    // The lane reads only these members of its Worker.
    return worker as unknown as Worker;
  };
  const lane = createWorkerLane(
    {
      startWorker,
      disposal: 'terminate',
      languageName: 'Test',
      sharedNamePattern: /^\w+$/,
      packageEcosystem: undefined
    },
    {onLog: () => undefined, onPackages: () => undefined, onEnd: () => undefined}
  );
  return {lane, posts};
}

function createLaneFixture() {
  const workers = new Set<Worker>();
  const notices = new Map<string, () => void>();
  const entered = new Promise<void>(resolve => notices.set('entered', resolve));
  const disposed = new Promise<void>(resolve => notices.set('disposed', resolve));
  const onEnd = vi.fn();
  const lane = createWorkerLane(
    {
      startWorker: () => {
        const worker = new Worker(new URL('./laneWorker.fixture.ts', import.meta.url), {type: 'module'});
        workers.add(worker);
        worker.addEventListener(
          'message',
          (event: MessageEvent<{readonly value: {readonly type: string}}>) => {
            notices.get(event.data.value.type)?.();
          }
        );
        return worker;
      },
      disposal: 'close',
      languageName: 'Test',
      sharedNamePattern: /^\w+$/,
      packageEcosystem: undefined
    },
    {onLog: () => undefined, onPackages: () => undefined, onEnd}
  );
  return {
    lane,
    workers,
    entered,
    disposed,
    onEnd,
    request: {
      cellName: 'held',
      generation: 0,
      modulePath: 'cell.held',
      source: 'count',
      inputs: {},
      livePaths: [],
      languageInput: {language: 'python' as const, packages: undefined},
      notebookFiles: NO_NOTEBOOK_FILES,
      pins: {}
    },
    dispose: () => {
      for (const worker of workers) {
        worker.terminate();
      }
    }
  };
}

function assertGraphRows(value: unknown): asserts value is {readonly rows: readonly unknown[]} {
  if (value === null || typeof value !== 'object' || !('rows' in value) || !Array.isArray(value.rows)) {
    throw new Error('The worker must return nested rows.');
  }
}

function assertGraphContainers(value: {readonly rows: readonly unknown[]}): asserts value is TransportGraph {
  if (
    !('lookup' in value) ||
    !(value.lookup instanceof Map) ||
    !('shared' in value) ||
    !('values' in value) ||
    !(value.values instanceof Set) ||
    !('self' in value)
  ) {
    throw new Error('The worker must preserve the graph containers.');
  }
}
