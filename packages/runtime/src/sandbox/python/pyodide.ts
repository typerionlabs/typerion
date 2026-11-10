/** What Pyodide's every call throws once it failed past recovery. */
const FATAL_PATTERN = /Pyodide already (?:fatally failed|exited)/;

/** Whether Pyodide failed past recovery, so its Worker must end. */
export function checkIsFatal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  return 'pyodide_fatal_error' in error || FATAL_PATTERN.test(String((error as Error).message));
}
