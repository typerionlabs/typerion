import type {Notebook} from '@typerionlabs/format';

/*
 * Types.
 */

/** Offsets are UTF-16. */
export type CellOffset = {
  readonly notebook: Notebook;
  readonly cell: string;
  readonly offset: number;
};

/** The end is exclusive. */
export type CellSpan = {readonly from: number; readonly to: number};

export type CellEdit = CellSpan & {readonly insert: string};

export type CellHover = CellSpan & {
  readonly markdown: string;
};

export type CellCompletion = {
  readonly label: string;
  readonly labelDetail: string | undefined;
  /** Where an auto-import comes from, such as `cell:config`. */
  readonly source: string | undefined;
  /** An LSP `CompletionItemKind`, such as 2 for a method. */
  readonly kind: number | undefined;
  readonly detail: string | undefined;
  readonly sortText: string;
  readonly edit: CellEdit;
  /** The language service's own item, passed back unchanged to `resolveCompletion`. */
  readonly item: LanguageCompletionItem;
};

export type CellCompletions = {
  /** The cell's source the completions were computed for. They apply only to that text. */
  readonly cellSource: string;
  readonly from: number;
  /** When false, the editor can filter these items as typing goes on, rather than ask again. */
  readonly isIncomplete: boolean;
  readonly items: readonly CellCompletion[];
};

export type ResolvedCompletion = {
  /** The cell's source the edits were computed for. They apply only to that text. */
  readonly cellSource: string;
  readonly detail: string | undefined;
  readonly documentation: string | undefined;
  readonly additionalEdits: readonly CellEdit[];
};

export type CellSignature = {
  readonly label: string;
  readonly parameters: readonly CellSpan[];
  readonly documentation: string | undefined;
  readonly activeParameter: number | undefined;
};

export type CellSignatureHelp = {
  readonly signatures: readonly CellSignature[];
  readonly activeSignature: number;
};

export type DefinitionTarget =
  | ({readonly kind: 'cell'; readonly cell: string} & CellSpan)
  // A name another kind of cell shares, which TypeScript reads through a module Typerion made.
  | {readonly kind: 'export'; readonly cell: string; readonly name: string | undefined}
  | {readonly kind: 'node'; readonly specifier: string; readonly name: string | undefined}
  | {readonly kind: 'declaration'; readonly path: string};

/** One cell's share of a rename. Its edits don't overlap, and apply only to `source`. */
export type CellRenameChange = {
  readonly cell: string;
  readonly source: string;
  readonly edits: readonly CellEdit[];
};

/** One cell's uses of a symbol, in source order. Its spans apply only to `source`. */
export type CellReferences = {
  readonly cell: string;
  readonly source: string;
  readonly spans: readonly CellSpan[];
};

/** A cell that reads a renamed name in a way no checker follows, by the kind of cell it is. */
export type UnfollowedReader = {readonly cell: string; readonly kind: 'sql' | 'r'};

/**
 * A search's answer: each cell's places, each R cell once where it first reads the name, and the cells
 * that read the name where no search can list.
 */
export type ReferencesAnswer = {
  readonly places: readonly CellReferences[];
  /**
   * A bare name in R can also be a data frame's column, so an R cell's uses past its first aren't followed.
   */
  readonly firstReads: readonly CellReferences[];
  readonly unlisted: readonly UnfollowedReader[];
};

/** A refusal for unfollowed readers keeps them, so another language's readers can join the reason. */
export type RenameOutcome =
  | {readonly kind: 'renamed'; readonly changes: readonly CellRenameChange[]}
  | {readonly kind: 'refused'; readonly reason: string; readonly unfollowed?: readonly UnfollowedReader[]};

/** The shapes from here on are the Language Server Protocol's. Lines and characters are zero-based. */
export type TypeScriptPosition = {readonly line: number; readonly character: number};

export type TypeScriptRange = {readonly start: TypeScriptPosition; readonly end: TypeScriptPosition};

export type TypeScriptTextEdit = {readonly range: TypeScriptRange; readonly newText: string};

export type TypeScriptMarkup = {readonly kind: 'markdown' | 'plaintext'; readonly value: string} | string;

export type TypeScriptHover = {
  readonly contents: {readonly value: string};
  readonly range?: TypeScriptRange;
};

export type LanguageCompletionItem = {
  readonly label: string;
  readonly labelDetails?: {readonly detail?: string; readonly description?: string};
  readonly kind?: number;
  readonly detail?: string;
  readonly documentation?: TypeScriptMarkup;
  readonly sortText?: string;
  readonly insertText?: string;
  readonly textEdit?:
    | TypeScriptTextEdit
    | {readonly newText: string; readonly insert: TypeScriptRange; readonly replace: TypeScriptRange};
  readonly additionalTextEdits?: readonly TypeScriptTextEdit[];
  readonly data?: unknown;
};

export type TypeScriptCompletionList = {
  readonly isIncomplete: boolean;
  readonly items: readonly LanguageCompletionItem[];
};

export type TypeScriptSignatureHelp = {
  readonly signatures: readonly {
    readonly label: string;
    readonly documentation?: TypeScriptMarkup;
    readonly parameters?: readonly {
      readonly label: string | readonly [number, number];
      readonly documentation?: TypeScriptMarkup;
    }[];
    readonly activeParameter?: number;
  }[];
  readonly activeSignature?: number;
  readonly activeParameter?: number;
  /** The native callee or contextual token in the queried document's UTF-16 coordinates. */
  readonly callOwner?: TypeScriptRange;
};

export type TypeScriptLocation = {readonly path: string; readonly range: TypeScriptRange};

export type TypeScriptRename =
  | {readonly kind: 'renamed'; readonly editsByPath: ReadonlyMap<string, readonly TypeScriptTextEdit[]>}
  | {readonly kind: 'refused'; readonly reason: string};
