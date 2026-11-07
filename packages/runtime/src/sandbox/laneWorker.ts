/*
 * The Worker's side of a lane: each run the runtime sends gets one reply, which the runtime checks.
 */

import type {LaneDisposeRequest, LaneReply, LaneRunRequest} from '#/sandbox/workerLane.ts';
import {MAX_ERROR_LENGTH} from '#/schemas/messages.ts';

/** @sideEffect Serializes runs and namespace drops. Disposal bypasses pending work. */
export function answerLaneRuns(
  runCell: (request: LaneRunRequest) => Promise<LaneReply>,
  dropCell: (request: {
    readonly cellName: string;
    readonly modulePath: string;
    readonly generation: number;
  }) => Promise<void>,
  lifetime: AbortController | undefined
): void {
  const work = {tail: Promise.resolve(), isDisposed: false};
  self.addEventListener(
    'message',
    (
      event: MessageEvent<
        | LaneRunRequest
        | LaneDisposeRequest
        | {
            readonly type: 'drop-cell';
            readonly cellName: string;
            readonly modulePath: string;
            readonly generation: number;
          }
      >
    ) => {
      const request = event.data;
      if (work.isDisposed) {
        return;
      }
      if ('type' in request && request.type === 'dispose') {
        work.isDisposed = true;
        try {
          lifetime?.abort();
        } finally {
          self.close();
        }
        return;
      }
      work.tail = work.tail
        .then(async () => {
          if (work.isDisposed) {
            return;
          }
          if ('type' in request) {
            await dropCell(request);
            return;
          }
          const reply = await runCell(request);
          if (!work.isDisposed) {
            self.postMessage(reply);
          }
        })
        .catch((error: unknown) => {
          if (work.isDisposed) {
            return;
          }
          const text = error instanceof Error ? error.message : String(error);
          self.postMessage({type: 'fatal', error: text.slice(0, MAX_ERROR_LENGTH)} satisfies LaneReply);
        });
    }
  );
}
