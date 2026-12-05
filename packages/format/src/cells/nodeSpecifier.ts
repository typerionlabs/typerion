/*
 * Constants.
 */

const NODE_SPECIFIER_PATTERN = /^typerion:(?:[a-z][a-z0-9-]*|@[a-z][a-z0-9-]*)\/[a-z][a-z0-9-]*$/;

/*
 * Helpers.
 */

/** A notebook or constants set, distinct from built-in modules and private dependency-cell paths. */
export function checkIsNodeSpecifier(specifier: string): boolean {
  return NODE_SPECIFIER_PATTERN.test(specifier);
}
