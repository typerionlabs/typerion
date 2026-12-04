import type {
  CellCompletion,
  CellCompletions,
  CellHover,
  CellSignatureHelp,
  CellSpan,
  ResolvedCompletion,
  SqlCompletionCatalog,
  UnfollowedReader
} from '@typerionlabs/compiler';

/*
 * Types.
 */

/** The authored source grammar controls completion edits and documentation. */
export type CompletionSourceMode = 'typescript' | 'python' | 'lua' | 'r' | 'markdown';

export type PackageSelection = {readonly source: 'npm' | 'pypi'; readonly name: string};

export type PackageHover = CellHover & {
  readonly pinned?: PackageSelection & {readonly version: string};
  /** A source definition can be opened, rather than only a package's declaration. */
  readonly hasDefinition?: boolean;
};
export type SqlCompletionOption = {
  readonly label: string;
  readonly type: string;
  readonly apply?: string;
  readonly detail?: string;
  readonly documentation?: string;
};

export type SqlCompletions = {
  readonly from: number;
  readonly to?: number;
  readonly options: readonly SqlCompletionOption[];
};

/**
 * The checker's language service, scoped to one code cell or Markdown cell's live expressions. Offsets
 * are UTF-16 offsets into `source`, the cell's text as its editor held it when it asked.
 */
export type CellLanguageService = {
  readonly hover: (source: string, offset: number) => Promise<PackageHover | undefined>;
  /** Available when the page can open its dependency version chooser. */
  readonly openPackage?: (selection: PackageSelection) => void;
  readonly complete: (
    source: string,
    offset: number,
    triggerCharacter: string | undefined
  ) => Promise<CellCompletions | undefined>;
  readonly resolve: (source: string, item: CellCompletion['item']) => Promise<ResolvedCompletion | undefined>;
  readonly signatureHelp: (
    source: string,
    offset: number,
    triggerCharacter: string | undefined
  ) => Promise<CellSignatureHelp | undefined>;
  /**
   * Shows the definition of the symbol at `offset`, which may be in another cell. Returns why not.
   */
  readonly goToDefinition: (source: string, offset: number) => Promise<string | undefined>;
  /** Renames the symbol at `offset` in every cell that uses it. Returns why it couldn't. */
  readonly rename: (source: string, offset: number, newName: string) => Promise<string | undefined>;
  /** Every place the cells use the symbol at `offset`, or why there are none to list. */
  readonly findReferences: (source: string, offset: number) => Promise<SymbolReferences | string>;
  readonly revealReference: (reference: SymbolReference) => void;
  /** Shows a cell from its top, for a reader the list names without a place in it. */
  readonly revealCell: (cellName: string) => void;
  /** Drops the cell's questions still in flight, whose answers an edit has made stale. */
  readonly cancel: () => void;
  /** The specifiers this cell may import at once: the cells above it, then the built-ins. */
  readonly readImportableSpecifiers: () => readonly ImportableSpecifier[];
  /** The host's notebooks and constants sets that could complete `query`, until `signal` aborts. */
  readonly searchImportableNodes: (
    query: string,
    signal: AbortSignal
  ) => Promise<readonly ImportableSpecifier[]>;
  readonly readSqlCompletionCatalog?: () => Promise<SqlCompletionCatalog | undefined>;
};

/** One place a symbol is used, as the references list shows it. */
export type SymbolReference = {
  readonly cellName: string;
  /** `cell` for an R cell listed once, where it first reads the name, since R's uses aren't followed. */
  readonly scope: 'place' | 'cell';
  readonly span: CellSpan;
  /** One-based. */
  readonly line: number;
  /** The line's code, which `match` marks the name in. */
  readonly text: string;
  readonly match: CellSpan;
};

export type SymbolReferences = {
  readonly name: string;
  readonly references: readonly SymbolReference[];
  /** The cells that read the name where no search can place it, in notebook order. */
  readonly unlisted: readonly UnfollowedReader[];
};

/** A suggestion for an import's specifier. Both fields are plain text, shown as text and never as markup. */
export type ImportableSpecifier = {readonly specifier: string; readonly detail: string};

/** Speaks `text` through a live region, for screen reader users who can't see a tooltip. */
export type Announce = (text: string) => void;
