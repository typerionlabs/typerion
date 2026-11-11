/*
 * A file a figure needs that didn't arrive whole, such as its chart library or the chart font, which
 * only a fresh frame loads again, told apart from a figure that threw as it drew.
 */

import type {MissingPackage} from '#/schemas/messages.ts';

/*
 * Constants.
 */

const LOAD_FAILURE = Symbol('typerion.loadFailure');

/*
 * Helpers.
 */

export function createLoadFailure(
  message: string,
  failure?: {readonly cause: 'package-load'; readonly package?: MissingPackage}
): Error {
  return Object.assign(new Error(message), {[LOAD_FAILURE]: true}, failure);
}

export function checkIsLoadFailure(error: unknown): error is Error & {
  readonly [LOAD_FAILURE]: true;
  readonly cause?: 'package-load';
  readonly package?: MissingPackage;
} {
  return typeof error === 'object' && error !== null && LOAD_FAILURE in error;
}

/** Font failures retain their load tag without becoming npm failures. */
export function readPackageLoadFailure(error: unknown) {
  if (!checkIsLoadFailure(error) || error.cause !== 'package-load') {
    return undefined;
  }
  return error.package === undefined ? {cause: error.cause} : {cause: error.cause, package: error.package};
}
