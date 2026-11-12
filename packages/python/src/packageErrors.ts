/** A package failure callers can report without losing the underlying cause. */
export class PythonPackageError extends Error {
  readonly code:
    | 'network'
    | 'missing-project'
    | 'missing-release'
    | 'unsupported-wheel'
    | 'integrity'
    | 'module-mismatch'
    | 'invalid-wheel'
    | 'invalid-metadata'
    | 'unlocked'
    | 'resolution'
    | 'source-limit'
    | 'version-conflict'
    | 'invalid-pin';

  constructor(code: PythonPackageError['code'], message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PythonPackageError';
    this.code = code;
  }
}
