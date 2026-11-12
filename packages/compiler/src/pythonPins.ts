import {quoteAuthorText} from '@typerionlabs/format';

/*
 * Constants.
 */

/** A PyPI project's name as PEP 508 allows it, the rule pip itself applies. */
const PYPI_NAME_PATTERN = /^(?:[A-Z0-9]|[A-Z0-9][A-Z0-9._-]*[A-Z0-9])$/i;

/**
 * A version as PEP 440's own permissive pattern reads it, the one pip parses with, so no version PyPI
 * serves is refused: an epoch, every spelling of a pre, post or dev release, a leading `v`, and a local
 * `+…` part all pass. Prose, empty text and stray characters don't.
 */
const PYPI_VERSION_PATTERN =
  /^\s*v?(?:\d+!)?\d+(?:\.\d+)*(?:[-_.]?(?:a|b|c|rc|alpha|beta|pre|preview)[-_.]?\d*)?(?:-\d+|[-_.]?(?:post|rev|r)[-_.]?\d*)?(?:[-_.]?dev[-_.]?\d*)?(?:\+[a-z0-9]+(?:[-_.][a-z0-9]+)*)?\s*$/i;

/*
 * Helpers.
 */

/**
 * What's wrong with one of the lock's PyPI pins, as a clause that ends without its remedy, or
 * `undefined` when PyPI could serve it. An importer who can't fix the lock reads it without one.
 */
export function findPythonPinProblem(name: string, version: string): string | undefined {
  if (!checkIsPythonPackageName(name)) {
    return `The lock's PyPI package ${quoteAuthorText(name)} isn't a package name`;
  }
  if (!PYPI_VERSION_PATTERN.test(version)) {
    return `The lock's PyPI version for ${quoteAuthorText(name)}, ${quoteAuthorText(version)}, isn't a version`;
  }
  return undefined;
}

/** Whether `name` is a PyPI project's name as PEP 508 allows it. */
export function checkIsPythonPackageName(name: string): boolean {
  return PYPI_NAME_PATTERN.test(name);
}
