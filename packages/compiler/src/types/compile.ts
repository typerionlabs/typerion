import type {LockEcosystem, LockTables, Notebook, PublishedNotebookSnapshot} from '@typerionlabs/format';
import type {LuaPackageEnvironment} from '@typerionlabs/lua';
import type {PythonPackageEnvironment} from '@typerionlabs/python';

import type {CompileCode} from '#/runProblems.ts';
import type {
  CellEdit,
  CellSpan,
  LanguageCompletionItem,
  TypeScriptCompletionList,
  TypeScriptHover,
  TypeScriptLocation,
  TypeScriptPosition,
  TypeScriptRename,
  TypeScriptSignatureHelp,
  TypeScriptTextEdit
} from '#/types/language.ts';

/*
 * Types.
 */

/**
 * Finds a constants module or a published notebook. A pin requests that exact immutable snapshot.
 */
export type DependencyResolver = (specifier: string, pinnedHash?: string) => Promise<DependencyResolution>;

/** Published notebook content is verified before the compiler uses it. */
export type DependencyResolution =
  | {readonly kind: 'found'; readonly source: string}
  | {readonly kind: 'notebook'; readonly snapshot: PublishedNotebookSnapshot}
  | {readonly kind: 'missing'}
  /** A notebook that was published and is no longer available, which a mistyped address isn't. */
  | {readonly kind: 'removed'}
  | {readonly kind: 'failed'; readonly reason: string};

/** `unused` is an import nothing reads, which the editor fades and never lists, counts or stops on. */
export type ProblemSeverity = 'error' | 'warning' | 'info' | 'unused';

/** Where a problem sits in its cell's source: lines and columns count from 1, and the end is exclusive. */
export type CellRange = {
  readonly line: number;
  readonly column: number;
  readonly endLine: number;
  readonly endColumn: number;
};

/**
 * A problem in the editor's words. A cell's has a range, or none for the cell as a whole. Its code is
 * namespaced by the checker that found it, as `ts2322`, or plain for the compiler's own.
 */
/**
 * One way to fix a problem: edit its source, add its HTML view, or share a name from another cell.
 */
export type ProblemFix =
  | {readonly kind: 'edit'; readonly title: string; readonly edits: readonly CellEdit[]}
  | {readonly kind: 'share'; readonly title: string; readonly cell: string; readonly name: string}
  | {readonly kind: 'view'; readonly title: string};

export type CompileProblem = {
  readonly severity: ProblemSeverity;
  readonly code: CompileCode;
  readonly message: string;
  readonly fixes?: readonly ProblemFix[];
  /** The imported cell behind TS18046, whose run state the editor can explain. */
  readonly unknownCell?: string;
} & (
  | {readonly kind: 'cell'; readonly cell: string; readonly range: CellRange | undefined}
  | {readonly kind: 'notebook'}
);

/** A cell's problem at UTF-16 offsets, before its range is worked out. */
export type SourceProblem = {
  readonly cell: string;
  readonly span: {readonly from: number; readonly to: number} | undefined;
  readonly severity: ProblemSeverity;
  readonly code: CompileCode;
  readonly message: string;
  readonly fixes?: readonly ProblemFix[];
};

/**
 * Statically declared value names. A partial catalog never asserts that an unlisted name is absent.
 * Names do not promise that a value has run or crosses languages.
 */
export type ValueExports = {
  readonly names: readonly string[];
  readonly completeness: 'complete' | 'partial';
};

/** What the runtime runs: TypeScript, data and SQL cells, and text cells with live values. */
export type BuiltNotebook = {
  readonly javascriptByCell: ReadonlyMap<string, string>;
  /** The exact-version module URL of each package the cells import, by the specifier they write. */
  readonly moduleUrlByPackage: ReadonlyMap<string, string>;
  /** Real authored export positions. Missing positions reveal the known cell without a guessed range. */
  readonly definitionPositionsByCell: ReadonlyMap<string, ReadonlyMap<string, CellSpan>>;
  readonly valueExportsByCell: ReadonlyMap<string, ValueExports>;
  readonly pythonPackages?: PythonPackageEnvironment;
  readonly luaPackages?: LuaPackageEnvironment;
  /** One captured dependency graph. Runtime adapters never fetch a newer notebook during a run. */
  readonly dependencies?: {
    readonly imports: ReadonlyMap<string, string>;
    readonly javascriptByModule: ReadonlyMap<string, string>;
    readonly valueExportsByModule: ReadonlyMap<string, ValueExports>;
    readonly notebooks: readonly {
      readonly specifier: string;
      readonly snapshot: PublishedNotebookSnapshot;
      readonly notebook: Notebook;
      readonly entryModule: string;
      readonly moduleByCell: ReadonlyMap<string, string>;
      /** Context-bound SDK aliases owned by this snapshot. */
      readonly moduleByBuiltIn?: ReadonlyMap<string, string>;
      readonly imports: ReadonlyMap<string, string>;
      readonly moduleUrlByPackage: ReadonlyMap<string, string>;
      readonly pythonPackages?: PythonPackageEnvironment;
      readonly luaPackages?: LuaPackageEnvironment;
    }[];
  };
};

/** A package a cell imports that couldn't be resolved, and why. */
export type PackageFailure = {
  readonly ecosystem: LockEcosystem;
  readonly name: string;
  readonly reason: string;
  /** The code a problem reporting this failure carries. */
  readonly code: CompileCode;
  /**
   * Its registry couldn't be reached, as against one that lacks the package. npm and PyPI failures
   * carry this in their problems' codes instead, so they leave it out.
   */
  readonly isUnreachable?: boolean;
};

/**
 * Every problem, in cell order, then the notebook's own, and the built notebook when none is an error.
 */
export type BuildResult = {
  readonly problems: readonly CompileProblem[];
  /**
   * Holds every cell that compiled, its own errors or not, which `listStoppedCells` names. Absent only
   * when a problem stops every cell: the import graph's, the notebook's own, or one beside a package or
   * an imported notebook that failed to load.
   */
  readonly built: BuiltNotebook | undefined;
  /** Each package the build resolved that the notebook's lock doesn't pin yet, for the caller to merge. */
  readonly lockAdditions: LockTables;
  /** Complete ecosystem replacements. An empty table removes its ecosystem. */
  readonly lockUpdates?: {readonly packages: LockTables; readonly resolved: LockTables};
  readonly packageFailures: readonly PackageFailure[];
  /** Source-derived dependency use, absent when the build stopped before package analysis. */
  readonly dependencies?: {
    readonly pythonUsers?: Readonly<Record<string, readonly string[]>>;
    readonly packages: readonly {
      readonly source: LockEcosystem | 'python';
      readonly name: string;
      readonly cellNames: readonly string[];
      readonly version?: string;
      readonly from?: string;
      /** A direct import's location, valid only for this checked cell source. */
      readonly at?:
        | {
            readonly cell: string;
            readonly source: string;
            readonly span: CellSpan;
          }
        | undefined;
    }[];
    readonly nodes: readonly {
      readonly specifier: string;
      readonly cellNames: readonly string[];
      readonly kind: 'notebook' | 'constants' | undefined;
      /** A notebook's own title, or `undefined` for a constants set, a node not found, or no title. */
      readonly title: string | undefined;
      readonly failure: string | undefined;
    }[];
  };
  /**
   * Pinned packages no cell imports, by ecosystem and normalized name. A missing ecosystem means its
   * check stopped before it could establish ownership. Pins stay until the author removes them.
   */
  readonly unimportedPins?: Readonly<Partial<Record<LockEcosystem, readonly string[]>>>;
  /** Complete direct notebook pins. An empty record removes pins for imports no longer authored. */
  readonly importPins?: Readonly<Record<string, string>>;
};

/**
 * The one seam the TypeScript compiler sits behind, so a swap of compiler touches one module. Its
 * diagnostics take the TypeScript API's own shape, which any compiler built on TypeScript can give.
 */
export type TypeScriptChecker = {
  /** A session reads `files` once, so files that change between checks are opened instead. */
  readonly startSession: (root: string, files: Readonly<Record<string, string>>) => TypeScriptSession;
};

/** A long-lived program, which an edit updates in place rather than rebuilds. */
export type TypeScriptSession = {
  readonly open: (path: string, text: string) => void;
  readonly change: (path: string, text: string) => void;
  readonly close: (path: string) => void;
  /** Type-checks the open files at `paths` and emits their JavaScript. */
  readonly check: (paths: readonly string[]) => Promise<TypeScriptCheck>;
  /** Language service calls throw only when the session crashed. */
  readonly hover: (path: string, position: TypeScriptPosition) => TypeScriptHover | undefined;
  readonly complete: (
    path: string,
    position: TypeScriptPosition,
    triggerCharacter: string | undefined
  ) => TypeScriptCompletionList | undefined;
  readonly resolveCompletion: (item: LanguageCompletionItem) => LanguageCompletionItem;
  /** Includes the selected invocation's native owner range in the queried document. */
  readonly signatureHelp: (
    path: string,
    position: TypeScriptPosition,
    triggerCharacter: string | undefined
  ) => TypeScriptSignatureHelp | undefined;
  readonly definition: (path: string, position: TypeScriptPosition) => readonly TypeScriptLocation[];
  /** Every use of the symbol at `position`, its declarations included. */
  readonly references: (path: string, position: TypeScriptPosition) => readonly TypeScriptLocation[];
  readonly rename: (path: string, position: TypeScriptPosition, newName: string) => TypeScriptRename;
  /**
   * The declarations of the open files at `paths`, as `tsc --declaration` writes them, by the `.d.ts`
   * path under the program's `outDir`. A file whose declarations can't be written is left out.
   */
  readonly declarations: (paths: readonly string[]) => ReadonlyMap<string, string>;
  /**
   * Whether a call ended the session, as against failing one request it couldn't serve, such as text
   * holding a NUL. Every call throws once it has.
   */
  readonly readHasCrashed: () => boolean;
  readonly dispose: () => void;
};

export type TypeScriptCheck = {
  /** Diagnostics that belong to no file, such as a broken configuration, come first. */
  readonly diagnostics: readonly TypeScriptDiagnostic[];
  /** The emitted JavaScript, by path. A file emits even with type errors. */
  readonly emitted: ReadonlyMap<string, string>;
};

export type TypeScriptDiagnostic = {
  readonly fileName?: string;
  /** UTF-16 offsets into the file. */
  readonly pos: number;
  readonly end: number;
  readonly code: number;
  /** 0 warning, 1 error, 2 suggestion, 3 message. */
  readonly category: 0 | 1 | 2 | 3;
  readonly text: string;
  /** Whether it reports code nothing reads, which an editor fades. */
  readonly reportsUnnecessary?: boolean;
  readonly messageChain?: readonly TypeScriptDiagnostic[];
  /** The language service's fixes, each only edits to this diagnostic's own file. */
  readonly fixes?: readonly TypeScriptFix[];
  readonly unknownCell?: string;
};

/** A language service fix, as it titles it, with its edits to one file. */
export type TypeScriptFix = {readonly title: string; readonly edits: readonly TypeScriptTextEdit[]};
