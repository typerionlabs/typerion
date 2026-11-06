import {describe, expect, test} from 'vite-plus/test';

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
