/*
 * The Worker's side of a lane: each run the runtime sends gets one reply, which the runtime checks.
 */

import * as v from 'valibot';

import {collectPickReferences, registerPickReferences} from '#/sandbox/pickTransport.ts';
import {prepareTableClone, restoreTableColumns} from '#/sandbox/tableColumns.ts';
import type {TableCloneTransport} from '#/sandbox/tableColumns.ts';
import {laneChartRequestSchema, laneRQuestionSchema, laneShareRequestSchema} from '#/sandbox/workerLane.ts';
import type {
  LaneChartRequest,
  LaneDisposeRequest,
  LaneLanguage,
  LanePreloadRequest,
  LaneReply,
  LaneRuntimeFilesRequest,
  LaneRQuestion,
  LaneRunRequest,
  LaneShareRequest
} from '#/sandbox/workerLane.ts';
import {MAX_ERROR_LENGTH} from '#/schemas/messages.ts';
import type {RAnswer} from '#/schemas/messages.ts';

/*
 * Types.
 */

type LaneDropRequest = {
  readonly type: 'drop-cell';
  readonly cellName: string;
  readonly modulePath: string;
  readonly generation: number;
};

/** @sideEffect Answers ordered lane work, with disposal allowed to interrupt a parked interpreter. */
export function answerLaneRuns<Language extends LaneLanguage>(
  runCell: (request: LaneRunRequest<Language>) => Promise<LaneReply>,
  dropCell: (request: {
    readonly cellName: string;
    readonly modulePath: string;
    readonly generation: number;
  }) => Promise<void>,
  lifetime: AbortController | undefined,
  redrawChart?: (request: LaneChartRequest) => Promise<LaneReply>,
  askR?: (request: LaneRQuestion) => Promise<RAnswer | undefined>,
  preload?: () => Promise<unknown>,
  shareValues?: (request: LaneShareRequest) => Promise<LaneReply>
): void {
  // `queued` counts work begun or waiting, which a question never waits behind.
  const work = {tail: Promise.resolve(), isDisposed: false, queued: 0};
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
  const answerShare = async (request: LaneShareRequest): Promise<void> => {
    const parsed = v.safeParse(laneShareRequestSchema, request);
    if (!parsed.success || shareValues === undefined) {
      throw new Error('This language cannot share values on request.');
    }
    const reply = await shareValues(parsed.output);
    if (!work.isDisposed) {
      postLaneReply(reply);
    }
  };
  /** Answers outside the queue: nothing while work is under way, so a question never delays a run. */
  const answerQuestion = async (request: LaneRQuestion): Promise<void> => {
    const parsed = v.safeParse(laneRQuestionSchema, request);
    // A question nobody can answer is left for the host's bound, never a reason to end the language.
    if (!parsed.success || askR === undefined) {
      return;
    }
    const answer = work.queued > 0 ? undefined : await askR(parsed.output);
    if (!work.isDisposed) {
      postLaneReply({type: 'r-answered', id: parsed.output.id, answer});
    }
  };
  /** Runs, redraws and drops wait their turn, one at a time, in the order they came. */
  const queueWork = (
    request: LaneRunRequest<Language> | LaneChartRequest | LaneShareRequest | LaneDropRequest
  ): void => {
    work.queued += 1;
    work.tail = work.tail
      .then(async () => {
        if (work.isDisposed) {
          return;
        }
        if ('type' in request && request.type === 'redraw-chart') {
          await answerRedraw(request);
          return;
        }
        if ('type' in request && request.type === 'share-values') {
          await answerShare(request);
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
      .catch(reportFailure)
      .finally(() => {
        work.queued -= 1;
      });
  };
  /** Disposal, questions and preloads skip the queue, since none may wait behind a run. */
  const answerTypedRequest = (
    request:
      | LaneDisposeRequest
      | LaneChartRequest
      | LaneRQuestion
      | LanePreloadRequest
      | LaneRuntimeFilesRequest
      | LaneShareRequest
      | LaneDropRequest
  ): void => {
    switch (request.type) {
      case 'dispose':
        work.isDisposed = true;
        try {
          lifetime?.abort();
        } finally {
          self.close();
        }
        return;
      case 'ask-r':
        answerQuestion(request).catch(reportFailure);
        return;
      case 'preload':
        startEnginePreload(preload);
        return;
      // The Worker's runtime files take this port on a listener of their own.
      case 'runtime-files':
        return;
      default:
        queueWork(request);
    }
  };
  self.addEventListener(
    'message',
    (
      event: MessageEvent<
        TableCloneTransport & {
          readonly value:
            | LaneRunRequest<Language>
            | LaneDisposeRequest
            | LaneChartRequest
            | LaneRQuestion
            | LanePreloadRequest
            | LaneRuntimeFilesRequest
            | LaneShareRequest
            | LaneDropRequest;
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
        if ('type' in request) {
          answerTypedRequest(request);
          return;
        }
        queueWork(request);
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

/**
 * The first real run owns startup-failure reporting, since preload has no cell result.
 * @sideEffect Starts the existing engine initialization.
 */
function startEnginePreload(preload: (() => Promise<unknown>) | undefined): void {
  if (preload === undefined) {
    return;
  }
  void Promise.resolve()
    .then(preload)
    .catch(() => undefined);
}
