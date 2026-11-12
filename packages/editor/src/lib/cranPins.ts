import type {Notebook} from '@typerionlabs/format';
import {cranPinsSchema} from '@typerionlabs/runtime/schemas';
import * as v from 'valibot';

/**
 * The CRAN archives a notebook's R cells install, read from its lock: `undefined` when it has no R cell,
 * or why the lock's broad strings don't fit the stricter run protocol.
 */
export function readCranPins(
  notebook: Notebook
):
  | {readonly kind: 'pins'; readonly pins: v.InferOutput<typeof cranPinsSchema> | undefined}
  | {readonly kind: 'refused'; readonly reason: string} {
  if (!notebook.cells.some(cell => cell.language === 'r')) {
    return {kind: 'pins', pins: undefined};
  }
  const parsed = v.safeParse(cranPinsSchema, {
    ...notebook.lock.resolved.cran,
    ...notebook.lock.packages.cran
  });
  if (parsed.success) {
    return {kind: 'pins', pins: parsed.output};
  }
  const issue = parsed.issues[0];
  const path = v.getDotPath(issue);
  const location = path === undefined ? 'CRAN lock' : `CRAN lock "${path}"`;
  return {kind: 'refused', reason: `${location}: ${issue.message}`};
}
