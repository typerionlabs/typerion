import {answerLaneRuns} from '#/sandbox/laneWorker.ts';

/*
 * Constants.
 */

const lifetime = new AbortController();
const state = {runs: 0};

/*
 * Script.
 */

lifetime.signal.addEventListener('abort', () => {
  self.postMessage({type: 'disposed'});
});

answerLaneRuns(
  async request => {
    state.runs += 1;
    if (request.source === 'park') {
      self.postMessage({type: 'entered'});
      await new Promise<never>(() => undefined);
    }
    return {type: 'finished', id: request.id, exports: {runs: state.runs}, code: {}};
  },
  async () => undefined,
  lifetime
);
