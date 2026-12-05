/** The pinned interpreter operations used by package resolution and notebook execution. */
export type Pyodide = {
  readonly loadedPackages: Readonly<Record<string, string>>;
  readonly globals: {
    readonly get: (name: string) => unknown;
    readonly set: (name: string, value: unknown) => void;
    readonly delete: (name: string) => boolean;
  };
  readonly runPython: (code: string) => unknown;
  readonly runPythonAsync: (code: string) => Promise<unknown>;
  readonly toPy: (value: unknown) => unknown;
  readonly FS: {
    readonly analyzePath: (path: string) => {readonly exists: boolean};
    readonly mkdirTree: (path: string) => void;
    readonly writeFile: (
      path: string,
      bytes: Uint8Array<ArrayBuffer>,
      options?: {readonly canOwn: boolean}
    ) => void;
    readonly open: (path: string, flags: 'w') => unknown;
    readonly write: (
      stream: unknown,
      bytes: Uint8Array,
      offset: number,
      length: number,
      position: number
    ) => number;
    readonly close: (stream: unknown) => void;
    readonly chmod: (path: string, mode: number) => void;
    readonly unlink: (path: string) => void;
  };
  readonly loadPackage: (
    names: string | readonly string[],
    options?: {
      readonly messageCallback?: (message: string) => void;
      readonly errorCallback?: (message: string) => void;
      readonly checkIntegrity?: boolean;
    }
  ) => Promise<unknown>;
  readonly loadPackagesFromImports: (
    code: string,
    options: {
      readonly messageCallback: (message: string) => void;
      readonly errorCallback: (message: string) => void;
    }
  ) => Promise<unknown>;
  readonly setStdout: (options: {readonly batched: (text: string) => void}) => void;
  readonly setStderr: (options: {readonly batched: (text: string) => void}) => void;
};
