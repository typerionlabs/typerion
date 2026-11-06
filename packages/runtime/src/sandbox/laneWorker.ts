/*
 * The Worker's side of a lane: each run the runtime sends gets one reply, which the runtime checks.
 */

import type {LaneReply, LaneRunRequest} from '#/sandbox/workerLane.ts';
import {MAX_ERROR_LENGTH} from '#/schemas/messages.ts';

/** @sideEffect Answers runs and permanent namespace drops in their arrival order. */
export function answerLaneRuns(
  runCell: (request: LaneRunRequest) => Promise<LaneReply>,
  dropCell: (request: {
    readonly cellName: string;
    readonly modulePath: string;
    readonly generation: number;
  }) => Promise<void>
): void {
  const work = {tail: Promise.resolve()};
  self.addEventListener(
    'message',
    (
      event: MessageEvent<
        | LaneRunRequest
        | {
            readonly type: 'drop-cell';
            readonly cellName: string;
            readonly modulePath: string;
            readonly generation: number;
          }
      >
    ) => {
      const request = event.data;
      work.tail = work.tail
        .then(async () => {
          if ('type' in request) {
            await dropCell(request);
            return;
          }
          self.postMessage(await runCell(request));
        })
        .catch((error: unknown) => {
          const text = error instanceof Error ? error.message : String(error);
          self.postMessage({type: 'fatal', error: text.slice(0, MAX_ERROR_LENGTH)} satisfies LaneReply);
        });
    }
  );
}
