import type {TextRunOutput} from '#/textTemplate.ts';

/*
 * Helpers.
 */

/** Projects only the original run's captured canonical plan, never re-parsing either source. */
export function projectTextValues(
  output: TextRunOutput | undefined
): ReadonlyMap<string, readonly (string | undefined)[]> {
  const values = new Map<string, (string | undefined)[]>();
  if (output === undefined) {
    return values;
  }
  for (const [index, expression] of output.expressions.entries()) {
    const occurrences = values.get(expression);
    if (occurrences === undefined) {
      values.set(expression, [output.values[index]]);
    } else {
      occurrences.push(output.values[index]);
    }
  }
  return values;
}
