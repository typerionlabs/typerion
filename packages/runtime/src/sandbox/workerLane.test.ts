import {describe, expect, test, vi} from 'vite-plus/test';

import {signal, untrack} from '#/sandbox/signals.ts';
import {createWorkerLane, readLaneInput} from '#/sandbox/workerLane.ts';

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
  const id = event.data.id;
  const installed = {glue: {version: '1.8.1', sha256: '${SHA_256}'}};
  self.postMessage({type: 'packages', cellName: 'other', installed});
  self.postMessage({type: 'packages', id: id + 1, installed});
  self.postMessage({type: 'packages', id, installed});
  self.postMessage({type: 'finished', id, exports: {}, code: {}});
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
          worker.addEventListener('message', (event: MessageEvent<{readonly type: string}>) => {
            notices.get(event.data.type)?.();
          });
          return worker;
        },
        disposal: 'close',
        languageName: 'Test',
        sharedNamePattern: /^\w+$/,
        packageEcosystem: undefined
      },
      {onLog: () => undefined, onPackages: () => undefined, onEnd}
    );
    const request = {
      cellName: 'held',
      generation: 0,
      modulePath: 'cell.held',
      source: '',
      inputs: {},
      livePaths: [],
      pins: {}
    };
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
      for (const worker of workers) {
        worker.terminate();
      }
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
