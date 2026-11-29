/*
 * Types.
 */

export type PythonDiagnostics = {
  readonly mark: (
    stage: 'cached assets checked' | 'Pyodide started' | 'packages installed',
    cell?: string
  ) => void;
  readonly workerCreated: (worker: Worker) => void;
  readonly messagePosted: (event: {readonly type: string; readonly name?: string}) => void;
};

/*
 * Constants.
 */

/** The browser-test build supplies the hook. Release builds eliminate its optional calls. */
export const pythonDiagnostics: PythonDiagnostics | undefined = undefined;
