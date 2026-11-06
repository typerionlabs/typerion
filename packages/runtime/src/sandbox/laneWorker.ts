/*
 * The Worker's side of a lane: each run the runtime sends gets one reply, which the runtime checks.
 */

import type {LaneReply, LaneRunRequest} from '#/sandbox/workerLane.ts';

/** @sideEffect Answers each run the lane sends with `runCell`'s reply, for as long as the Worker lives. */
export function answerLaneRuns(runCell: (request: LaneRunRequest) => Promise<LaneReply>): void {
  self.addEventListener('message', (event: MessageEvent<LaneRunRequest>) => {
    void runCell(event.data).then(reply => self.postMessage(reply satisfies LaneReply));
  });
}
