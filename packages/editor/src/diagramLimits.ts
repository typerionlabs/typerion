/*
 * Constants.
 */

/** How long one diagram's own drawing may take, from when its turn starts, before it gives up. */
export const DIAGRAM_DEADLINE_MS = 5_000;

/** UTF-16 code units match JavaScript's source string lengths. */
export const MAX_DIAGRAM_SOURCE_LENGTH = 50_000;

/*
 * Helpers.
 */

/** Uses a fixed locale so the app can quote the same refusal in its limits page. */
export function computeDiagramSourceProblem(): string {
  return `Diagram source is limited to ${MAX_DIAGRAM_SOURCE_LENGTH.toLocaleString('en-US')} characters. Simplify this diagram.`;
}
