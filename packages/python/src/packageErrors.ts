/*
 * Types.
 */

/** Why a package failed. Stable, since checks report it as a finding's code. */
export type PythonPackageErrorCode = (typeof PYTHON_PACKAGE_ERROR_CODES)[number];

/*
 * Constants.
 */

export const PYTHON_PACKAGE_ERROR_CODES = [
  'network',
  'missing-project',
  'missing-release',
  'unsupported-wheel',
  'integrity',
  'module-mismatch',
  'invalid-wheel',
  'invalid-metadata',
  'unlocked',
  'resolution',
  'source-limit',
  'version-conflict',
  'invalid-pin'
] as const;

/*
 * Helpers.
 */

/** A package failure callers can report without losing the underlying cause. */
export class PythonPackageError extends Error {
  readonly code: PythonPackageErrorCode;

  constructor(code: PythonPackageErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PythonPackageError';
    this.code = code;
  }
}
