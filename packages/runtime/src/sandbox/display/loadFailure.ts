/*
 * A file a figure needs that didn't arrive whole, such as its chart library or the chart font, which
 * only a fresh frame loads again, told apart from a figure that threw as it drew.
 */

/*
 * Constants.
 */

const LOAD_FAILURE = Symbol('typerion.loadFailure');

/*
 * Helpers.
 */

export function createLoadFailure(message: string): Error {
  return Object.assign(new Error(message), {[LOAD_FAILURE]: true});
}

export function checkIsLoadFailure(error: unknown): boolean {
  return typeof error === 'object' && error !== null && LOAD_FAILURE in error;
}
