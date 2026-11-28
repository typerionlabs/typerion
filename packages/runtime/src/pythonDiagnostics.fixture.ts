import * as v from 'valibot';
import {onTestFailed} from 'vite-plus/test';

import type {RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Schemas.
 */

const stageSchema = v.object({
  channel: v.literal('typerion-python-test-stage'),
  stage: v.string(),
  at: v.number(),
  workerId: v.optional(v.string()),
  cell: v.optional(v.string())
});

/*
 * Helpers.
 */

/** @sideEffect Retains test-only marks and prints them only if this test fails, including timeouts. */
export function capturePythonDiagnostics(
  frame: HTMLIFrameElement,
  origin: string
): {
  readonly receive: (message: RuntimeMessage) => void;
  readonly dispose: () => void;
} {
  const started = performance.timeOrigin + performance.now();
  const trace = {
    marks: [
      {
        channel: 'typerion-python-test-stage',
        stage: 'runtime frame created',
        at: started
      }
    ] as v.InferOutput<typeof stageSchema>[]
  };
  const listen = (event: MessageEvent<unknown>): void => {
    if (event.source !== frame.contentWindow || event.origin !== origin) {
      return;
    }
    const parsed = v.safeParse(stageSchema, event.data);
    if (parsed.success) {
      trace.marks = [...trace.marks, parsed.output];
    }
  };
  window.addEventListener('message', listen);
  onTestFailed(() => {
    const marks = trace.marks.toSorted((left, right) => left.at - right.at);
    const last = marks.at(-1)!;
    const elapsed = performance.timeOrigin + performance.now() - last.at;
    const lines = marks.map((mark, index) => {
      const previous = marks[index - 1]?.at ?? started;
      const context = Object.entries({worker: mark.workerId, cell: mark.cell})
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => `${key}=${value}`)
        .join(' ');
      return `  +${(mark.at - started).toFixed(1)} ms (delta ${(mark.at - previous).toFixed(1)} ms) ${mark.stage} ${context}`;
    });
    console.error(
      `Python runtime boundaries: last reached "${last.stage}", ${elapsed.toFixed(1)} ms since last mark\n${lines.join('\n')}`
    );
  });
  return {
    receive: message => {
      if (
        message.type === 'cell-finished' ||
        message.type === 'cell-failed' ||
        message.type === 'run-finished'
      ) {
        trace.marks = [
          ...trace.marks,
          {
            channel: 'typerion-python-test-stage',
            stage: `host received ${message.type}`,
            at: performance.timeOrigin + performance.now(),
            cell: 'name' in message ? message.name : undefined
          }
        ];
      }
    },
    dispose: () => window.removeEventListener('message', listen)
  };
}
