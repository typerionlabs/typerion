import * as v from 'valibot';

import {DIAGRAM_DEADLINE_MS} from '#/diagramLimits.ts';
import {computeDotProblem, computeDotSvgProblem, dotReplySchema, dotRequestSchema} from '#/dotProtocol.ts';
import type {DotReply, DotRequest} from '#/dotProtocol.ts';

/*
 * Types.
 */

type Job = {
  readonly request: DotRequest;
  readonly complete: (reply: DotReply) => void;
  deadline: number;
  timeout: number | NodeJS.Timeout | undefined;
  cleanup: (() => void) | undefined;
  settled: boolean;
};

/*
 * Helpers.
 */

/**
 * One active WASM worker at a time. Each request's deadline covers its own startup and layout, never its
 * wait behind others, so a notebook with many diagrams draws each one on its own merits.
 */
export function createDotWorkerClient(
  createWorker: () => {
    postMessage(message: DotRequest): void;
    addEventListener(type: string, listener: EventListener): void;
    removeEventListener(type: string, listener: EventListener): void;
    terminate(): void;
  }
) {
  const queued = new Set<Job>();
  let active: Job | undefined;
  const finish = (job: Job, reply: DotReply): void => {
    if (job.settled) {
      return;
    }
    job.settled = true;
    clearTimeout(job.timeout);
    job.cleanup?.();
    queued.delete(job);
    if (active === job) {
      active = undefined;
    }
    job.complete(reply);
    queueMicrotask(startNext);
  };
  const startNext = (): void => {
    if (active !== undefined) {
      return;
    }
    const job = queued.values().next().value;
    if (job === undefined) {
      return;
    }
    queued.delete(job);
    active = job;
    job.deadline = performance.now() + DIAGRAM_DEADLINE_MS;
    job.timeout = setTimeout(() => finish(job, deadlineReply()), DIAGRAM_DEADLINE_MS);
    try {
      const worker = createWorker();
      const receive: EventListener = event => {
        if (performance.now() >= job.deadline) {
          finish(job, deadlineReply());
          return;
        }
        const parsed = v.safeParse(dotReplySchema, event instanceof MessageEvent ? event.data : undefined);
        finish(job, parsed.success ? parsed.output : readInvalidReply(parsed.issues));
      };
      const fail: EventListener = event => {
        event.preventDefault();
        finish(job, {
          type: 'unavailable',
          problem: 'The Graphviz worker stopped before completing this diagram.'
        });
      };
      job.cleanup = () => {
        worker.removeEventListener('message', receive);
        worker.removeEventListener('error', fail);
        worker.removeEventListener('messageerror', fail);
        worker.terminate();
      };
      worker.addEventListener('message', receive);
      worker.addEventListener('error', fail);
      worker.addEventListener('messageerror', fail);
      worker.postMessage(job.request);
    } catch {
      finish(job, {
        type: 'unavailable',
        problem: 'The Graphviz worker could not start or receive this diagram.'
      });
    }
  };
  return (request: DotRequest): Promise<DotReply> => {
    const parsed = v.safeParse(dotRequestSchema, request);
    if (!parsed.success) {
      return Promise.resolve({type: 'problem', problem: computeDotProblem(parsed.issues, 'request')});
    }
    return new Promise(resolve => {
      const job: Job = {
        request: parsed.output,
        complete: resolve,
        deadline: Number.POSITIVE_INFINITY,
        timeout: undefined,
        cleanup: undefined,
        settled: false
      };
      queued.add(job);
      startNext();
    });
  };
}

/** An oversized drawing is the diagram's own problem. Any other bad reply is the worker's. */
function readInvalidReply(issues: Parameters<typeof computeDotProblem>[0]): DotReply {
  const problem = computeDotProblem(issues, 'reply');
  return problem === computeDotSvgProblem() ? {type: 'problem', problem} : {type: 'unavailable', problem};
}

/**
 * A diagram too slow to draw in time isn't shown to be wrong: the page's drawing gives up at the same
 * deadline, and a faster machine may finish it.
 */
function deadlineReply(): DotReply {
  return {
    type: 'unavailable',
    problem: `Graphviz exceeded its ${DIAGRAM_DEADLINE_MS / 1_000}-second drawing deadline. Simplify this diagram.`
  };
}
