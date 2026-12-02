import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {answerLaneRuns} from '#/sandbox/laneWorker.ts';
import {prepareTableClone} from '#/sandbox/tableColumns.ts';
import type {LaneNotebookFiles, LaneReply, LaneRunRequest} from '#/sandbox/workerLane.ts';

/*
 * Constants.
 */

/** A run among no notebook files, in the root notebook's folder. */
const NO_NOTEBOOK_FILES: LaneNotebookFiles = {folder: '/notebook', listed: {}, named: []};

const REQUEST: LaneRunRequest = {
  id: 1,
  cellName: 'held',
  generation: 0,
  modulePath: 'cell.held',
  source: '',
  inputs: {},
  livePaths: [],
  languageInput: {language: 'python', packages: undefined},
  notebookFiles: NO_NOTEBOOK_FILES,
  pins: {}
};

/*
 * Tests.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('answerLaneRuns disposal', () => {
  test.each(['finish', 'throw'] as const)(
    'closes ahead of a parked run and suppresses its late %s and queued work',
    async outcome => {
      const scope = new EventTarget();
      const postMessage = vi.fn();
      const lifetime = new AbortController();
      const close = vi.fn(() => expect(lifetime.signal.aborted).toBe(true));
      vi.stubGlobal('self', Object.assign(scope, {postMessage, close}));
      const settlement: {
        finish?: (reply: LaneReply) => void;
        fail?: (error: Error) => void;
      } = {};
      const parked = new Promise<LaneReply>((resolve, reject) => {
        settlement.finish = resolve;
        settlement.fail = reject;
      });
      const run = vi.fn(() => parked);
      const drop = vi.fn(async () => undefined);
      answerLaneRuns(run, drop, lifetime);
      const send = (data: unknown): void => {
        scope.dispatchEvent(new MessageEvent('message', {data: prepareTableClone(data)}));
      };

      send(REQUEST);
      await Promise.resolve();
      expect(run).toHaveBeenCalledTimes(1);
      send({...REQUEST, id: 2});
      send({type: 'drop-cell', cellName: 'held', modulePath: 'cell.held', generation: 0});
      send({type: 'dispose'});
      expect(close).toHaveBeenCalledTimes(1);
      send({...REQUEST, id: 3});
      if (outcome === 'finish') {
        settlement.finish?.({type: 'finished', id: 1, exports: {}, code: {}});
      } else {
        settlement.fail?.(new Error('The interpreter answered after disposal.'));
      }
      await nextTask();

      expect(run).toHaveBeenCalledTimes(1);
      expect(drop).not.toHaveBeenCalled();
      expect(postMessage).not.toHaveBeenCalled();
    }
  );

  test('does not start a run disposed before its queue continuation starts', async () => {
    const scope = new EventTarget();
    const close = vi.fn();
    vi.stubGlobal('self', Object.assign(scope, {postMessage: vi.fn(), close}));
    const run = vi.fn(async (): Promise<LaneReply> => ({type: 'finished', id: 1, exports: {}, code: {}}));
    answerLaneRuns(run, async () => undefined, undefined);

    scope.dispatchEvent(new MessageEvent('message', {data: prepareTableClone(REQUEST)}));
    scope.dispatchEvent(new MessageEvent('message', {data: prepareTableClone({type: 'dispose'})}));
    await nextTask();

    expect(close).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('answerLaneRuns preload', () => {
  test('does not reply to a failed preload or suppress a later run failure', async () => {
    const scope = new EventTarget();
    const postMessage = vi.fn();
    vi.stubGlobal('self', Object.assign(scope, {postMessage, close: vi.fn()}));
    const preload = vi.fn(async () => {
      throw new Error('Preload failed.');
    });
    const run = vi.fn(async (): Promise<LaneReply> => ({
      type: 'failed',
      id: 1,
      error: 'Run failed.',
      isFatal: false
    }));
    answerLaneRuns(run, async () => undefined, undefined, undefined, undefined, preload);

    scope.dispatchEvent(new MessageEvent('message', {data: prepareTableClone({type: 'preload'})}));
    await nextTask();
    expect(preload).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();

    scope.dispatchEvent(new MessageEvent('message', {data: prepareTableClone(REQUEST)}));
    await nextTask();
    expect(run).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({value: {type: 'failed', id: 1, error: 'Run failed.', isFatal: false}})
    );
  });
});

/*
 * Helpers.
 */

/** @sideEffect Queues a task after pending promise continuations, without a timing-based sleep. */
function nextTask(): Promise<void> {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      channel.port2.close();
      resolve();
    };
    channel.port2.postMessage(undefined);
  });
}
