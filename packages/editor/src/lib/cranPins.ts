import {quoteAuthorText} from '@typerionlabs/format';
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
  return {kind: 'refused', reason: describeCranPinIssue(parsed.issues[0])};
}

/** The schema says what's wrong. This names the entry it's about, as the author wrote it. */
function describeCranPinIssue(issue: v.BaseIssue<unknown>): string {
  const [entry, field] = issue.path ?? [];
  if (entry === undefined) {
    return issue.message;
  }
  const name = String(entry.key);
  if (field?.key === 'version') {
    return `The lock's CRAN version for ${quoteAuthorText(name)}, ${quoteAuthorText(String(field.value))}, ${issue.message}`;
  }
  return `The lock's CRAN package ${quoteAuthorText(name)} ${issue.message}`;
}
