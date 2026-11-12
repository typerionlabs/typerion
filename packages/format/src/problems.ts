/*
 * Types.
 */

/** Codes are stable: tools match on them. */
export type ErrorCode = (typeof ERROR_CODES)[number];

export type WarningCode = (typeof WARNING_CODES)[number];

export type NotebookError = {
  readonly severity: 'error';
  readonly code: ErrorCode;
  readonly line: number;
  readonly message: string;
};

export type NotebookWarning = {
  readonly severity: 'warning';
  readonly code: WarningCode;
  readonly line: number;
  readonly message: string;
};

export type Problem = NotebookError | NotebookWarning;

/** Why a writer refuses a notebook. Stable, like the reader's codes. */
export type WriteErrorCode = (typeof WRITE_ERROR_CODES)[number];

/*
 * Constants.
 */

export const ERROR_CODES = [
  'nul-byte',
  'missing-front-matter',
  'front-matter-not-yaml',
  'front-matter-not-mapping',
  'missing-version',
  'newer-version',
  'invalid-front-matter-field',
  'reserved-front-matter-key',
  'unknown-preview-cell',
  'invalid-cell-name',
  'duplicate-cell-name',
  'unknown-cell-language',
  'unclosed-fence',
  'invalid-read-part',
  'csv-unclosed-quote',
  'csv-row-length',
  'invalid-column-name',
  'invalid-column-type',
  'invalid-result-column',
  'invalid-shared-name',
  'companion-without-cell',
  'lock-not-toml',
  'invalid-lock-entry'
] as const;

export const WARNING_CODES = ['unnamed-cell-fence', 'repeated-closing-block', 'unread-lock-fence'] as const;

export const WRITE_ERROR_CODES = [
  'invalid-notebook',
  'duplicate-cell-name',
  'unknown-preview-cell',
  'reserved-key',
  'unwritable-attribute',
  'unwritable-prose',
  'trailing-whitespace',
  'unwritable-character',
  'read-back-differs'
] as const;

/** Object keys a schema library or a plain object treats as special, which no notebook key may use. */
export const RESERVED_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/*
 * Helpers.
 */

/** Thrown deep in the reader and caught once at its entry, which returns it as a `NotebookError`. */
export class NotebookFileError extends Error {
  readonly code: ErrorCode;
  readonly line: number;

  constructor(code: ErrorCode, line: number, message: string) {
    super(message);
    this.name = 'NotebookFileError';
    this.code = code;
    this.line = line;
  }
}

/** A notebook no file can hold so that it reads back the same. */
export class NotebookWriteError extends Error {
  readonly code: WriteErrorCode;

  constructor(code: WriteErrorCode, message: string) {
    super(message);
    this.name = 'NotebookWriteError';
    this.code = code;
  }
}
