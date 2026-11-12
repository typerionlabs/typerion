/*
 * Constants.
 */

/** TanStack Query's own count, kept for a failure that may pass on a later try. */
const RETRIES_FOR_A_PASSING_FAILURE = 3;

/*
 * Components.
 */

/**
 * A store's refusal to keep a notebook, in words fit to show the person who asked. A caller that creates
 * at a chosen id must be ready for it. A refusal never passes on a later try, so nothing retries it.
 */
export class StoreRefusal extends Error {
  override readonly name = 'StoreRefusal';
}

/*
 * Helpers.
 */

/** A query's `retry`: never for a refusal, which says it won't work, and TanStack's default otherwise. */
export function retryUnlessRefused(failureCount: number, error: Error): boolean {
  return !(error instanceof StoreRefusal) && failureCount < RETRIES_FOR_A_PASSING_FAILURE;
}
