import {describe, expect, test, vi} from 'vite-plus/test';

import {signal, untrack} from '#/sandbox/signals.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';
import {createWorkerLane, readLaneInput} from '#/sandbox/workerLane.ts';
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

/*
 * Constants.
 */

const SHA_256 = 'a'.repeat(64);

/**
 * A Worker whose cell code reports packages for the run it answers, for another cell by name, and for
 * a run that isn't the one it answers, before it finishes.
 */
const REPORTING_WORKER = `
self.addEventListener('message', event => {
  const id = event.data.value.id;
  const installed = {glue: {version: '1.8.1', sha256: '${SHA_256}'}};
  const post = value => self.postMessage({value, columns: new Map()});
  post({type: 'packages', cellName: 'other', installed});
  post({type: 'packages', id: id + 1, installed});
  post({type: 'packages', id, installed});
  post({type: 'finished', id, exports: {}, code: {}});
});
`;

/*
 * Tests.
 */

describe('createWorkerLane', () => {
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
      pins: {}
    };

    await startLane(undefined).run(request);
    expect(reported).toEqual([]);
    await startLane('cran').run(request);
    expect(reported).toEqual([['reader', 0, 'cran', {glue: {version: '1.8.1', sha256: SHA_256}}]]);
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
      const input = readLaneInput(
        {language: 'typescript', values: {nested: graph}, code: {}},
        'Test',
        'TypeScript'
      );
      expect(input.values.nested).toBe(graph);
      const request = {
        cellName: 'reader',
        generation: 0,
        modulePath: 'cell.reader',
        source: '',
        inputs: {'cell.source': input},
        livePaths: [],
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

  test('fails an invalid metadata envelope by request ID without breaking the next run', async () => {
    const url = URL.createObjectURL(
      new Blob(
        [
          `
      self.addEventListener('message', event => {
        const request = event.data.value;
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
      pins: {}
    };
    try {
      expect(await lane.run(request)).toMatchObject({
        kind: 'failed',
        error: expect.stringContaining("sent a result the runtime can't read")
      });
      expect(await lane.run({...request, source: 'good'})).toEqual({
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
});

describe('readLaneInput', () => {
  test("reads a signal's value, and leaves behind what can't cross, saying what it is and who reads it", () => {
    const count = signal(3);

    const fromTypeScript = untrack(() =>
      readLaneInput(
        {
          language: 'typescript',
          values: {count, when: new Date(0), double: (value: number) => value * 2, nodes: new WeakSet()},
          code: {}
        },
        'Python',
        'TypeScript'
      )
    );
    const fromR = readLaneInput({language: 'r', values: {total: 1}, code: {fit: 'lm'}}, 'Python', 'R');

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
});

/*
 * Helpers.
 */

/** @sideEffect Starts fixture Workers lazily and records their lifecycle messages. */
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
