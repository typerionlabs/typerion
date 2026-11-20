import * as v from 'valibot';

import {computeDiagramSourceProblem, MAX_DIAGRAM_SOURCE_LENGTH} from '#/diagramLimits.ts';

/*
 * Constants.
 */

export const DOT_JOB_TIMEOUT_MS = 5_000;
/** Caps UTF-16 code units before the native worker sends its SVG string back to the app. */
export const MAX_DOT_SVG_LENGTH = 2_000_000;
const MAX_PROBLEM_LENGTH = 1_024;

/*
 * Schemas.
 */

export const dotRequestSchema = v.strictObject({
  source: v.pipe(v.string(), v.maxLength(MAX_DIAGRAM_SOURCE_LENGTH, computeDiagramSourceProblem)),
  theme: v.picklist(['light', 'dark'])
});

export const dotReplySchema = v.variant('type', [
  v.strictObject({
    type: v.literal('drawing'),
    svg: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_DOT_SVG_LENGTH, computeDotSvgProblem))
  }),
  v.strictObject({
    type: v.literal('problem'),
    problem: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_PROBLEM_LENGTH)),
    /** The diagram line Graphviz couldn't read, counted from 1, when it names one. */
    line: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)))
  }),
  // Graphviz itself failed, which says nothing about whether the diagram is right.
  v.strictObject({
    type: v.literal('unavailable'),
    problem: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_PROBLEM_LENGTH))
  })
]);

/*
 * Inferred types.
 */

export type DotRequest = v.InferOutput<typeof dotRequestSchema>;
export type DotReply = v.InferOutput<typeof dotReplySchema>;

/*
 * Helpers.
 */

/** Only known budget refusals cross the worker boundary verbatim. */
export function computeDotProblem(
  issues: readonly (v.InferIssue<typeof dotRequestSchema> | v.InferIssue<typeof dotReplySchema>)[],
  kind: 'request' | 'reply'
): string {
  const budget = issues.find(
    issue =>
      issue.type === 'max_length' && (issue.path?.[0]?.key === 'source' || issue.path?.[0]?.key === 'svg')
  );
  if (budget !== undefined) {
    return budget.message;
  }
  return kind === 'request'
    ? 'The DOT diagram request is invalid.'
    : 'The Graphviz worker returned an invalid drawing.';
}

export function computeDotSvgProblem(): string {
  return `The Graphviz drawing is limited to ${MAX_DOT_SVG_LENGTH.toLocaleString('en-US')} characters. Simplify this diagram.`;
}
