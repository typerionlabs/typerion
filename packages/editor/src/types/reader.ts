import type {ProblemSeverity} from '@typerionlabs/compiler';
import type {Cell, ReadPart, ViewShell} from '@typerionlabs/format';
import type {NotebookText} from '@typerionlabs/format/notebook-text';
import type {TextMarks} from '@typerionlabs/format/notebook-text';
import type {SourceRecord} from '@typerionlabs/format/references';
import type {PreparedTextTemplate, TextSlot} from '@typerionlabs/format/text-preparation';
import type {
  ControlValue,
  RunCell,
  ReaderImports,
  RuntimeHost,
  TableMatch,
  TablePage,
  TableQuery
} from '@typerionlabs/runtime';

import type {PickOutcome} from '#/DataTable.tsx';
import type {LoadRecordedFigure} from '#/recordedFigures.ts';
import type {RunStore} from '#/runStore.ts';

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
  /** TypeScript's own code, as `TS2322`, absent for the compiler's own problems. */
  readonly code?: string;
  /**
   * Present while the notebook can still change. Preparation omits advisory problems before storing
   * a reader, so builds need no severity field.
   */
  readonly severity?: ProblemSeverity;
  readonly isRunStopping?: boolean;
};

/** A citation in prose as a reader draws it: the source it names and where in that source. */
export type ReaderCitation = {readonly key: string; readonly locator?: string};

/** A template's slot as a reader fills it. A formula keeps no text form, which only a fallback draws. */
export type ReaderSlot =
  | Exclude<TextSlot, {readonly citations: unknown} | {readonly formula: unknown}>
  | {readonly citations: readonly ReaderCitation[]}
  | Omit<Extract<TextSlot, {readonly formula: unknown}>, 'textParts'>;

/** A note reference, the one mark a reader reads, to number its backlinks. */
export type ReaderNoteMark = {
  readonly kind: 'note-reference';
  readonly id: string;
  readonly occurrence: number;
  /** The note definition it sits in, by its index in the template's `notes`. */
  readonly withinNote?: number;
};

/**
 * A cell's prepared prose as a reader renders it. Its `slots`, `marks` and `notes` are in prose order,
 * which a slot's index in `html` and a mark's `withinNote` rely on.
 */
export type ReaderTemplate = {
  readonly source: string;
  readonly html: string;
  readonly slots: readonly ReaderSlot[];
  readonly marks: readonly ReaderNoteMark[];
  readonly notes: readonly {readonly id: string; readonly html: string}[];
};

/** A notebook's numbering of its citations and notes. Each record is only looked up, by key. */
export type ReaderMarks = {
  readonly citations: Readonly<Record<string, number>>;
  readonly notes: Readonly<Record<string, number>>;
  readonly idPrefix?: string;
  readonly noteOwners?: Readonly<
    Record<string, {readonly anchorPrefix: string; readonly definitionIndex: number}>
  >;
  /** Each note's backlinks, in the order its references appear. */
  readonly noteBacklinks?: Readonly<
    Record<string, readonly {readonly targetId: string; readonly label: string}[]>
  >;
};

/**
 * The prose a reader renders: its templates by cell name, their numbering, the sources they cite in
 * citation order, and the bibliography's problems in source order. Records are only looked up.
 */
export type ReaderText = {
  readonly templates: Readonly<Record<string, ReaderTemplate>>;
  readonly notebook: {
    readonly marks: ReaderMarks;
    readonly citations: readonly {readonly number: number; readonly source: SourceRecord}[];
    readonly referenceProblems: readonly ReaderProblem[];
  };
};

/** The prose expressions a cell's run fills, in the order its source names them. */
export type ReaderRunSource = {readonly expressions: readonly string[]};

/** A cell's prose prepared before render: an author's whole template, or a reader's. */
export type PreparedTemplate = PreparedTextTemplate | ReaderTemplate;

/**
 * The prose an article renders, looked up through Maps: an author's prepared text, or a reader's read
 * once when its page mounts.
 */
export type ArticleProse = {
  readonly templates: ReadonlyMap<string, PreparedTemplate>;
  readonly notebook: {
    readonly marks: TextMarks;
    readonly citations: ReaderText['notebook']['citations'];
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
  readonly onRedrawChart: RuntimeHost['redrawChart'];
  readonly onInspectValue: RuntimeHost['inspectValue'];
  readonly onPickRows: (cellName: string, rowIds: readonly string[]) => PickOutcome;
  readonly onMatchRows: (cellName: string, match: TableMatch) => PickOutcome;
  readonly onRetry: () => void;
  /** Loads the drawing of a figure the page's record deferred, from a reader that holds such a record. */
  readonly onLoadFigure?: LoadRecordedFigure;
};

export type ArticleProblems = ReadonlyMap<string, readonly ReaderProblem[]>;

/**
 * A definition another notebook's link names, which a reader shows once: the defining cell's code,
 * hidden or not, with its line marked. Its host finds the place where it has the notebook, so a page
 * with no link loads nothing to find one.
 */
export type LinkedDefinition = {
  readonly name: string;
  /** The cell that defines it and the line, counted from 1, or `undefined` when the notebook doesn't. */
  readonly place: {readonly cellName: string; readonly line: number} | undefined;
  /**
   * Called once the reader has shown it, with the anchor of the cell it marked, or `undefined` when the
   * notebook doesn't define it. A host's address can then trade the name for the anchor, so a reload
   * returns to the cell without marking it again.
   */
  readonly onShown?: (cellAnchor: string | undefined) => void;
};

/**
 * The notebook and trusted build prepared together before a reader renders. It is plain JSON by type,
 * with no `Map`, `Date`, `null` or key whose value is `undefined`, so a host stores it as it is. Order
 * lives only in arrays: the page's cells, each cell's problems, and the parts of its text. A record is
 * only looked up by a cell's name or a mark's key, never iterated for order.
 */
export type NotebookReaderSource = {
  readonly page: ReaderPage;
  readonly program: {
    /** Its cells as a run takes them, less the controls a run restores, whose file values JSON can't hold. */
    readonly cells: readonly (RunCell extends infer Cell
      ? Cell extends unknown
        ? Omit<Cell, 'restoreControls'>
        : never
      : never)[];
    readonly moduleUrlByPackage: Readonly<Record<string, string>>;
    /** The notebooks it imports, as its build captured them, absent when it imports none. */
    readonly imports?: ReaderImports;
  };
  readonly text: ReaderText;
  readonly sources: Readonly<Record<string, ReaderRunSource>>;
  /** Each cell's problems, in source order, for the cells that have any. */
  readonly problems: Readonly<Record<string, readonly ReaderProblem[]>>;
};
