export class PythonCellStackError extends Error {
  readonly cell: string;

  constructor(cell: string, cause: Error) {
    super(cause.message, {cause});
    this.name = cause.name;
    this.cell = cell;
  }
}

export function checkIsPythonStackError(error: unknown): error is Error {
  return (
    error instanceof Error &&
    (error.name === 'RangeError' || error.name === 'InternalError' || error.name === 'RuntimeError') &&
    /maximum call stack size exceeded|too much recursion|call stack exhausted/i.test(error.message)
  );
}

/** Identifies the cell before the worker discards a trapped native instance. */
export function readPythonCell<T>(cell: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (checkIsPythonStackError(error)) {
      throw new PythonCellStackError(cell, error);
    }
    throw error;
  }
}
