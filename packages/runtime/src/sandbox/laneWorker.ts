/*
 * The Worker's side of a lane: each run the runtime sends gets one reply, which the runtime checks.
 */

import * as v from 'valibot';

import {collectPickReferences, registerPickReferences} from '#/sandbox/pickTransport.ts';
import {prepareTableClone, restoreTableColumns} from '#/sandbox/tableColumns.ts';
import type {TableCloneTransport} from '#/sandbox/tableColumns.ts';
import {laneChartRequestSchema} from '#/sandbox/workerLane.ts';
import type {LaneChartRequest, LaneDisposeRequest, LaneReply, LaneRunRequest} from '#/sandbox/workerLane.ts';
import {MAX_ERROR_LENGTH} from '#/schemas/messages.ts';

/** @sideEffect Answers ordered lane work, with disposal allowed to interrupt a parked interpreter. */
export function answerLaneRuns(
  runCell: (request: LaneRunRequest) => Promise<LaneReply>,
  dropCell: (request: {
    readonly cellName: string;
    readonly modulePath: string;
    readonly generation: number;
  }) => Promise<void>,
  lifetime: AbortController | undefined,
  redrawChart?: (request: LaneChartRequest) => Promise<LaneReply>
): void {
  const work = {tail: Promise.resolve(), isDisposed: false};
  const reportFailure = (error: unknown): void => {
    if (work.isDisposed) {
      return;
    }
    const text = error instanceof Error ? error.message : String(error);
    postLaneReply({type: 'fatal', error: text.slice(0, MAX_ERROR_LENGTH)});
  };
  const answerRedraw = async (request: LaneChartRequest): Promise<void> => {
    const parsed = v.safeParse(laneChartRequestSchema, request);
    if (!parsed.success || redrawChart === undefined) {
      throw new Error('This language cannot answer that chart request.');
    }
    const reply = await redrawChart(parsed.output);
    if (!work.isDisposed) {
      postLaneReply(reply);
    }
  };
  self.addEventListener(
    'message',
    (
      event: MessageEvent<
        TableCloneTransport & {
          readonly value:
            | LaneRunRequest
            | LaneDisposeRequest
            | LaneChartRequest
            | {
                readonly type: 'drop-cell';
                readonly cellName: string;
                readonly modulePath: string;
                readonly generation: number;
              };
        }
      >
    ) => {
      if (work.isDisposed) {
        return;
      }
      try {
        const transport = event.data;
        restoreTableColumns(transport);
        const request = transport.value;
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
            if ('type' in request && request.type === 'redraw-chart') {
              await answerRedraw(request);
              return;
            }
            if ('type' in request) {
              await dropCell(request);
              return;
            }
            registerPickReferences(request.pickReferences ?? []);
            const reply = await runCell(request);
            if (!work.isDisposed) {
              postLaneReply(reply);
            }
          })
          .catch(reportFailure);
      } catch (error) {
        reportFailure(error);
      }
    }
  );
}

/** Posts one private lane message together with its table-schema sidecar. */
export function postLaneReply(reply: LaneReply): void {
  const picks = collectPickReferences(reply);
  self.postMessage(prepareTableClone(picks.length === 0 ? reply : {reply, picks}));
}
