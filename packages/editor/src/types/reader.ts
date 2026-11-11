import type {Cell, Notebook} from '@typerionlabs/format';
import type {
  ControlValue,
  RunCell,
  RunDependencies,
  TableMatch,
  TablePage,
  TableQuery
} from '@typerionlabs/runtime';

import type {CellProblem} from '#/cellProblems.ts';
import type {PickOutcome} from '#/DataTable.tsx';
import type {NotebookText} from '#/notebookText.ts';
import type {RunSources} from '#/runStates.ts';
import type {RunStore} from '#/runStore.ts';
import type {PreparedTextTemplate} from '#/textTemplate.ts';

/** A cell keeps its citation namespace through an author rename. A standalone reader uses its name. */
export type ArticleCell = {
  readonly id: string;
  readonly cell: Cell;
};

/** Prepared prose belongs to these exact sources. It contains no live runtime values. */
export type ArticleText = {
  readonly templates: ReadonlyMap<string, PreparedTextTemplate>;
  readonly notebook: NotebookText;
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

export type ArticleProblems = ReadonlyMap<string, readonly CellProblem[]>;

/** The notebook and trusted build prepared together before a reader renders. */
export type NotebookReaderSource = {
  readonly notebook: Notebook;
  readonly program: {
    readonly cells: readonly RunCell[];
    readonly moduleUrlByPackage: ReadonlyMap<string, string>;
    /** The notebooks it imports, as its build captured them, absent when it imports none. */
    readonly imports?: RunDependencies;
  };
  readonly text: ArticleText;
  readonly sources: RunSources;
  readonly problems: ArticleProblems;
};
