import type {ErrorCode, Notebook, PublishedNotebookSnapshot} from '@typerionlabs/format';

import type {SourceProblem} from '#/types/compile.ts';

/*
 * Types.
 */

export type NotebookSourceImport = {
  readonly cell: string;
  readonly source: string;
  readonly specifier: string;
  readonly span: SourceProblem['span'];
  /** How a Python or R cell wrote the notebook, such as `typerion.examples.stars`, where it differs. */
  readonly spelling?: string;
};

export type NotebookImportFailure = {
  readonly code: SourceProblem['code'];
  readonly message: string;
  /** The notebook found removed, which each importer up the chain names in its own words. */
  readonly removed?: string;
  /** The notebook that couldn't be read, which each importer up the chain names in its own words. */
  readonly unread?: UnreadNotebook;
};

/**
 * An imported notebook that couldn't be read, by why: its file failed format's reader with `code`, what
 * arrived wasn't the snapshot published, or a notebook it imports isn't pinned. An unverified copy keeps
 * `why`: it isn't the one the lock pins, its bytes don't match its own hash, or the provider sent no
 * valid snapshot.
 */
export type UnreadNotebook =
  | {readonly kind: 'unreadable'; readonly notebook: string; readonly code: ErrorCode}
  | {
      readonly kind: 'unverified';
      readonly notebook: string;
      readonly why: 'pin-mismatch' | 'hash-mismatch' | 'invalid';
    }
  | {readonly kind: 'unpinned'; readonly notebook: string};

export type AcquiredNotebookDependency =
  | {readonly kind: 'module'; readonly specifier: string; readonly source: string}
  | {readonly kind: 'notebook'; readonly node: AcquiredNotebook};

export type AcquiredNotebook = {
  readonly key: string;
  readonly specifier: string;
  readonly snapshot: PublishedNotebookSnapshot;
  /** Only the exports cell's reachable cells, with the original lock and metadata. */
  readonly notebook: Notebook;
  readonly entryCell: string | undefined;
  readonly sourceImports: readonly NotebookSourceImport[];
  readonly imports: ReadonlyMap<string, AcquiredNotebookDependency>;
};

export type ImportedNotebookSelection = {
  readonly notebook: Notebook;
  readonly entryCell: string | undefined;
  readonly imports: readonly NotebookSourceImport[];
};

export type NotebookImportAcquisition = {
  readonly imports: ReadonlyMap<string, AcquiredNotebookDependency>;
  /** Dependency-first. One immutable owner per specifier and verified hash. */
  readonly nodes: readonly AcquiredNotebook[];
  readonly failures: ReadonlyMap<string, NotebookImportFailure>;
  /** The root notebook's complete current direct published pins, not a transitive flat map. */
  readonly pins: Readonly<Record<string, string>>;
};

export type NotebookImportReader = (notebook: Notebook) => Promise<readonly NotebookSourceImport[]>;
export type NotebookCellSelector = (
  notebook: Notebook,
  imports: readonly NotebookSourceImport[]
) => ImportedNotebookSelection;
