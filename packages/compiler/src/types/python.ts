import type {Cell, LockTables, Notebook} from '@typerionlabs/format';
import type {CALENDAR_DATE_TYPE, CLOCK_TIME_TYPE} from '@typerionlabs/format/temporal';
import type {PythonPackageEnvironment} from '@typerionlabs/python';

import type {LanguageAnswer, LanguageQuestion} from '#/types/checker.ts';
import type {PackageFailure, SourceProblem} from '#/types/compile.ts';
import type {CellReferences, CellSpan} from '#/types/language.ts';

/** Source-derived TypeScript data types, by Python cell name and shared name. */
export type PythonSharedTypes = ReadonlyMap<string, ReadonlyMap<string, string>>;

/** Authored identifier spans, by Python cell name and canonically shared name. */
export type PythonDefinitions = ReadonlyMap<string, ReadonlyMap<string, CellSpan>>;

/** A TypeScript module as Python sees it. */
export type TypeScriptStub = {
  /** The `.pyi` text: the typed dicts it needs, then one annotated line per name that is data. */
  readonly stub: string;
  /** The exported names that are code, which only TypeScript cells import. */
  readonly code: readonly string[];
};

/**
 * The stubs of the TypeScript modules Python cells import, by the path a cell imports each as, such as
 * `cell.fits` or `typerion.lab.peaks`.
 */
export type TypeScriptStubs = ReadonlyMap<string, TypeScriptStub>;

/** A browser check retries an exhausted cell once before leaving only that cell unchecked. */
export type PythonCheckRecovery = Readonly<Record<string, 'opaque' | 'unavailable'>>;

/** A notebook export reached through a generated language stub. */
export type SharedSymbol = {readonly cell: string; readonly name: string};

export type PythonChecker = {
  /**
   * Only representable data types of names listed by the cell's canonical `__all__`. `notebookSources`
   * is each imported notebook's Python exports cell, by the path a cell imports it as, and
   * `typeScriptStubs` types the TypeScript modules a cell imports.
   */
  readonly check: (
    cells: readonly Cell[],
    packageSources?: ReadonlyMap<string, string>,
    notebookSources?: ReadonlyMap<string, string>,
    typeScriptStubs?: TypeScriptStubs
  ) => Promise<PythonSharedTypes>;
  /** Unambiguous native identifier definitions in the owning cell's authored source. */
  readonly readDefinitions: (
    cells: readonly Cell[],
    packageSources?: ReadonlyMap<string, string>,
    notebookSources?: ReadonlyMap<string, string>,
    typeScriptStubs?: TypeScriptStubs
  ) => Promise<PythonDefinitions>;
  /** Native editor queries use the current notebook and already-loaded package sources. */
  readonly ask: (
    question: LanguageQuestion,
    packageSources?: ReadonlyMap<string, string>,
    notebookSources?: ReadonlyMap<string, string>,
    typeScriptStubs?: TypeScriptStubs
  ) => LanguageAnswer;
  /** A rename or a search, with the name it shares when another language's cell may read it. */
  readonly askSymbol: (
    question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
    packageSources?: ReadonlyMap<string, string>,
    notebookSources?: ReadonlyMap<string, string>,
    typeScriptStubs?: TypeScriptStubs
  ) => {readonly answer: LanguageAnswer; readonly shared: SharedSymbol | undefined};
  /** The Python cells that import `name` from `owner`, a cell in another language. */
  readonly askImporters: (
    notebook: Notebook,
    owner: string,
    name: string,
    packageSources?: ReadonlyMap<string, string>,
    notebookSources?: ReadonlyMap<string, string>,
    typeScriptStubs?: TypeScriptStubs
  ) => readonly CellReferences[];
  /** ty's diagnostics on every Python cell, in Typerion's words where a cell's sharing is the cause. */
  readonly readProblems: (
    cells: readonly Cell[],
    packageSources?: ReadonlyMap<string, string>,
    notebookSources?: ReadonlyMap<string, string>,
    typeScriptStubs?: TypeScriptStubs
  ) => Promise<readonly SourceProblem[]>;
};

export type PythonPackageCheck = {
  readonly sources: ReadonlyMap<string, string>;
  /** Every pinned package, which the lock records. */
  readonly environment: PythonPackageEnvironment | undefined;
  /** Only what the cells' imports need, which a run installs. */
  readonly runEnvironment: PythonPackageEnvironment | undefined;
  /**
   * The `[pypi]` roots no cell imports, by normalized name, which stay until the author removes them.
   * `undefined` when the check stopped, since a stopped check can't tell what each root provides.
   */
  readonly unimportedRoots: readonly string[] | undefined;
  readonly closureSha256: string | undefined;
  readonly lockAdditions: LockTables;
  readonly packageFailures: readonly PackageFailure[];
  /** Parents declared by verified wheels and the SDK, restricted to the selected environment. */
  readonly packageUsers?: Readonly<Record<string, readonly string[]>>;
  /** Imported packages supplied by the interpreter without authored pins. */
  readonly included?: readonly {
    readonly name: string;
    readonly version: string;
    readonly imports: readonly string[];
  }[];
  readonly problems: readonly SourceProblem[];
};

export type PythonDataType =
  | {
      readonly kind: 'scalar';
      readonly typescript:
        | 'number'
        | 'bigint'
        | 'boolean'
        | 'string'
        | 'null'
        | 'Date'
        | 'Uint8Array'
        | typeof CALENDAR_DATE_TYPE
        | typeof CLOCK_TIME_TYPE;
      readonly origin: 'builtins' | 'datetime' | 'types';
    }
  | {readonly kind: 'union'; readonly members: readonly PythonDataType[]}
  | {readonly kind: 'array'; readonly element: PythonDataType}
  | {readonly kind: 'tuple'; readonly elements: readonly PythonDataType[]}
  | {readonly kind: 'dictionary'; readonly key: PythonDataType; readonly value: PythonDataType}
  /** A total `TypedDict`'s fields in their declared order, with the source path that defines the class. */
  | {readonly kind: 'object'; readonly sourcePath: string; readonly fields: readonly PythonDataField[]};

/**
 * A `TypedDict` field. Its `name` is an ASCII Python identifier, which TypeScript reads bare as a property
 * name, its reserved words included.
 */
export type PythonDataField = {readonly name: string; readonly type: PythonDataType};

/**
 * A `TypedDict` class of a Python cell that shares names, with the reveal module's line for each field's
 * type, in the order the class declares them. Only a shared class reads in another cell.
 */
export type PythonTypedDict = {
  readonly name: string;
  readonly sourcePath: string;
  readonly isShared: boolean;
  readonly fields: readonly {readonly name: string; readonly line: number}[];
};

/** The data type a class name that ty reveals reads as, such as a shared `TypedDict`'s. */
export type NamedPythonTypeReader = (name: string) => PythonDataType | undefined;

export type PythonValueDefinition = {
  readonly cellName: string;
  readonly name: string;
  readonly isCode: boolean;
};

export type PythonSharedName = {
  readonly cellName: string;
  readonly name: string;
  readonly expression: string;
  /** Private annotations are read where the exported value is defined. */
  readonly typeSourcePath: string | undefined;
};

export type PythonSharedType = PythonSharedName & {readonly type: PythonDataType};
