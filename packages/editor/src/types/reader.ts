import type {Cell, ReadPart, ViewShell} from '@typerionlabs/format';
import type {
  ControlValue,
  RunCell,
  ReaderImports,
  TableMatch,
  TablePage,
  TableQuery
} from '@typerionlabs/runtime';

import type {PickOutcome} from '#/DataTable.tsx';
import type {NotebookText} from '#/notebookText.ts';
import type {RunSources} from '#/runStates.ts';
import type {RunStore} from '#/runStore.ts';
import type {PreparedTextTemplate} from '#/textTemplate.ts';

/** A cell keeps its citation namespace through an author rename. A standalone reader uses its name. */
export type ArticleCell = {
  readonly id: string;
  readonly cell: ReaderCell;
};

/** A cell as a reader's page shows it. A key with no value is absent, so it crosses as JSON. */
export type ReaderCell = {
  readonly name: string;
  readonly language: Cell['language'];
  readonly source: string;
  /** The `read` parts, absent for read mode's default. */
  readonly read?: readonly ReadPart[];
  readonly shell?: ViewShell;
};

/**
 * The notebook as a reader's page reads it, and nothing else: no front matter, references or lock
 * beyond the files its cells may read. A page and its server can be any number of deploys apart, so
 * the page form is additive only until a deliberate break. An optional field with its meaning when
 * absent is safe. Removing or retyping a field the page reads, or adding one whose absence an old page
 * would render wrongly, is a break, and raises `version`.
 */
export type ReaderPage = {
  /** The page form's version. A page refuses one higher than it knows, never rendering it. */
  readonly version: number;
  readonly title: string;
  readonly summary: string;
  readonly cells: readonly ReaderCell[];
  /** The lock's files, path to SHA-256, absent when it has none. */
  readonly files?: Readonly<Record<string, string>>;
};

/** Prepared prose belongs to these exact sources. It contains no live runtime values. */
export type ArticleText = {
  readonly templates: ReadonlyMap<string, PreparedTextTemplate>;
  readonly notebook: NotebookText;
};

/** A problem as a reader sees it: where it is and what it says. */
export type ReaderProblem = {
  readonly from: number;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  /** TypeScript's own code, as `TS2322`, or `undefined` for the compiler's own problems. */
  readonly code: string | undefined;
};

/** The prose a reader renders: its templates, their numbering and its sources, and their problems. */
export type ReaderText = {
  readonly templates: ReadonlyMap<string, PreparedTextTemplate>;
  readonly notebook: {
    readonly marks: NotebookText['marks'];
    readonly citations: NotebookText['citations'];
    readonly referenceProblems: readonly ReaderProblem[];
  };
};

/** The same live session drives both presentations. */
export type ReaderRuntime = {
  readonly runs: RunStore;
  readonly sandboxOrigin: string;
  readonly runtimeKey: number;
  readonly runId: number | undefined;
  readonly onReachCell: (cellName: string) => void;
  readonly onRunCell: (cellName: string) => void;
  readonly onStopCell: (cellName: string) => void;
  readonly onControlChange: (cellName: string, controlId: number, value: ControlValue) => void;
  readonly onQueryTable: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  readonly onPickRows: (cellName: string, rowIds: readonly string[]) => PickOutcome;
  readonly onMatchRows: (cellName: string, match: TableMatch) => PickOutcome;
  readonly onRetry: () => void;
};

export type ArticleProblems = ReadonlyMap<string, readonly ReaderProblem[]>;

/** The notebook and trusted build prepared together before a reader renders. */
export type NotebookReaderSource = {
  readonly page: ReaderPage;
  readonly program: {
    readonly cells: readonly RunCell[];
    readonly moduleUrlByPackage: ReadonlyMap<string, string>;
    /** The notebooks it imports, as its build captured them, absent when it imports none. */
    readonly imports?: ReaderImports;
  };
  readonly text: ReaderText;
  readonly sources: RunSources;
  readonly problems: ArticleProblems;
};
