/*
 * A CRAN pin's rule, which the check and the run share. This module imports nothing, so a build config that
 * Node loads natively can read it.
 */

/** A CRAN package's name: letters, digits and dots, starting with a letter. */
export const CRAN_PACKAGE_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9.]*$/;

/** A CRAN package's version, numbers joined by dots or dashes, such as `1.8.1` or `0.23-1`. */
export const CRAN_PACKAGE_VERSION_PATTERN = /^\d+(?:[.-]\d+)+$/;
