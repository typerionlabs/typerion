/** The exact package bytes admitted by a notebook's lock. */
export type PythonPackagePin = {readonly version: string; readonly sha256: string};

/** A single immutable wheel selected for a locked package. */
export type PythonWheel = PythonPackagePin & {readonly name: string; readonly url: string};

/**
 * Finds the PyPI project an import names, at the wheel a notebook would pin on first use.
 * @throws A `PythonPackageError` naming why the module can't be found or run.
 */
export type PythonProjectFinder = (module: string) => Promise<PythonWheel>;

/** Source files and real import roots from the same checked wheel. */
export type PythonWheelContents = {
  readonly wheel: PythonWheel;
  readonly sources: ReadonlyMap<string, string>;
  readonly modules: ReadonlySet<string>;
  /**
   * Every distribution its metadata's `Requires-Dist` names, normalized, whatever the requirement's
   * markers or extras, so it is a superset of what the wheel can need.
   */
  readonly requires: ReadonlySet<string>;
};

/** One acquisition shares expanded-source admission across its checked wheels. */
export type PythonWheelClient = {
  readonly locate: (name: string, pin: PythonPackagePin) => Promise<PythonWheel>;
  readonly downloadVerified: (wheel: PythonWheel) => Promise<Uint8Array<ArrayBuffer>>;
  readonly read: (wheel: PythonWheel, bytes?: Uint8Array<ArrayBuffer>) => Promise<PythonWheelContents>;
};

/** An authored absolute import's root module and its exact UTF-16 source span. */
export type PythonImport = {readonly module: string; readonly from: number; readonly to: number};

/** A package already supplied by the hash-checked Pyodide distribution. */
export type PythonNamedPin = PythonPackagePin & {readonly name: string};

/** A frozen environment shared by compiler preparation and native execution. */
export type PythonPackageEnvironment = {
  readonly wheels: readonly PythonWheel[];
  readonly pyodide: readonly PythonNamedPin[];
  readonly modules: readonly {readonly module: string; readonly packageName: string}[];
};

/** Resolver downloads are consumed by the compiler without fetching the same wheel again. */
export type PythonPackageResolution = {
  readonly wheels: readonly (PythonWheel & {readonly bytes: Uint8Array<ArrayBuffer>})[];
  readonly pyodide: readonly PythonNamedPin[];
};

/** Only lock creation may ask micropip to choose versions. */
export type PythonPackageResolver = {
  readonly resolve: (
    requirements: readonly string[],
    constraints: readonly string[]
  ) => Promise<PythonPackageResolution>;
};

/** A package in the immutable interpreter distribution, including its already-pinned dependencies. */
export type PythonBuiltinPackage = PythonNamedPin & {
  readonly fileName: string;
  readonly imports: readonly string[];
  readonly depends: readonly string[];
};

/** The verified catalog is readable without loading any Python interpreter code. */
export type PythonDistribution = {
  readonly lock: unknown;
  readonly packages: ReadonlyMap<string, PythonBuiltinPackage>;
  readonly modules: ReadonlySet<string>;
};
