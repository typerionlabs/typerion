import {allocateHeadingIds} from '#/headingIds.ts';
import type {ParsedBibtex, SourceRecord} from '#/references/index.ts';
import {computeTextNoteReferenceId} from '#/textTargets.ts';
import type {PreparedTextTemplate, TextProblem} from '#/types/text.ts';

/*
 * Types.
 */

export type TextMarks = {
  readonly citations: ReadonlyMap<string, number>;
  readonly notes: ReadonlyMap<string, number>;
  readonly idPrefix?: string;
  readonly headingIds?: ReadonlyMap<string, readonly string[]>;
  readonly noteOwners?: ReadonlyMap<
    string,
    {readonly anchorPrefix: string; readonly definitionIndex: number}
  >;
  readonly noteBacklinks?: ReadonlyMap<
    string,
    readonly {readonly targetId: string; readonly label: string}[]
  >;
};

/** Trusted renderer metadata. HTML and runtime values never enter notebook state. */
export type PreparedTextMetadata = Pick<PreparedTextTemplate, 'source' | 'marks'> & {
  readonly notes: readonly {readonly id: string}[];
  readonly headings?: readonly string[];
};

export type NotebookTextCell = PreparedTextMetadata & {
  readonly id: string;
  readonly anchorPrefix: string;
};

export type NotebookText = {
  readonly marks: TextMarks;
  readonly citations: readonly {readonly number: number; readonly source: SourceRecord}[];
  /** Canonical entries retain their spans in the unchanged authored bibliography. */
  readonly sources: ReadonlyMap<string, ParsedBibtex['entries'][number]>;
  readonly cells: ReadonlyMap<string, {readonly source: string; readonly problems: readonly TextProblem[]}>;
  readonly referenceProblems: readonly TextProblem[];
};

type ProblemWriter = (
  from: number,
  to: number,
  severity: TextProblem['severity'],
  code: string,
  message: string
) => TextProblem;

type ResolvedTextMarks = Omit<TextMarks, 'citations' | 'notes' | 'noteOwners' | 'noteBacklinks'> & {
  readonly citations: Map<string, number>;
  readonly notes: Map<string, number>;
  readonly noteOwners: NonNullable<TextMarks['noteOwners']>;
  readonly noteBacklinks: Map<string, {readonly targetId: string; readonly label: string}[]>;
};

/*
 * Helpers.
 */

/** Resolve notebook-wide owners before numbering the actual prose markers in row/source order. */
export function computeNotebookText({
  cells,
  references,
  idPrefix
}: {
  readonly cells: readonly NotebookTextCell[];
  readonly references: {readonly source: string; readonly parsed: ParsedBibtex};
  readonly idPrefix?: string;
}): NotebookText {
  const cellProblems = new Map<string, TextProblem[]>();
  const writers = new Map<string, ProblemWriter>();
  const noteOwners = collectNoteOwners(cells, cellProblems, writers);
  const sources = new Map(references.parsed.entries.map(entry => [entry.record.key, entry]));
  const citations = new Map<string, number>();
  const notes = new Map<string, number>();
  const orderedCitations: NotebookText['citations'][number][] = [];
  const noteBacklinks = new Map<string, {readonly targetId: string; readonly label: string}[]>();
  const usedHeadingIds = new Set<string>();
  const headingIds = new Map(
    cells.map(cell => [cell.anchorPrefix, allocateHeadingIds(cell.headings ?? [], usedHeadingIds)])
  );
  const marks: ResolvedTextMarks = {citations, notes, noteOwners, noteBacklinks, idPrefix, headingIds};
  visitNotebookCells(cells, cellProblems, writers, (cell, problems, problem) => {
    numberCellMarks(cell, marks, sources, orderedCitations, problems, problem);
  });
  visitNotebookCells(cells, cellProblems, writers, (cell, problems, problem) => {
    finishCellNotes(cell, marks, problems, problem);
  });
  return {
    marks,
    citations: orderedCitations,
    sources,
    cells: new Map(
      cells.map(cell => [
        cell.id,
        {
          source: cell.source,
          problems: (cellProblems.get(cell.id) ?? []).toSorted((left, right) => left.from - right.from)
        }
      ])
    ),
    referenceProblems: computeReferenceProblems(references, citations)
  };
}

/** @sideEffect Resolves ownership before numbering can inspect definition bodies. */
function collectNoteOwners(
  cells: readonly NotebookTextCell[],
  cellProblems: Map<string, TextProblem[]>,
  writers: Map<string, ProblemWriter>
): ResolvedTextMarks['noteOwners'] {
  const noteOwners = new Map<string, {readonly anchorPrefix: string; readonly definitionIndex: number}>();
  for (const cell of cells) {
    const problems: TextProblem[] = [];
    cellProblems.set(cell.id, problems);
    const problem = createProblemWriter(cell.source);
    writers.set(cell.id, problem);
    for (const mark of cell.marks) {
      if (mark.kind !== 'note-definition') {
        continue;
      }
      const note = cell.notes[mark.definitionIndex];
      if (note === undefined) {
        continue;
      }
      if (noteOwners.has(note.id)) {
        problems.push(
          problem(mark.idFrom, mark.idTo, 'error', 'duplicate-note', `Note "${note.id}" is already defined.`)
        );
        continue;
      }
      noteOwners.set(note.id, {anchorPrefix: cell.anchorPrefix, definitionIndex: mark.definitionIndex});
    }
  }
  return noteOwners;
}

/** @sideEffect Visits each cell with its source-bound diagnostics in notebook order. */
function visitNotebookCells(
  cells: readonly NotebookTextCell[],
  cellProblems: ReadonlyMap<string, TextProblem[]>,
  writers: ReadonlyMap<string, ProblemWriter>,
  visit: (cell: NotebookTextCell, problems: TextProblem[], problem: ProblemWriter) => void
): void {
  for (const cell of cells) {
    const problems = cellProblems.get(cell.id);
    const problem = writers.get(cell.id);
    if (problems === undefined || problem === undefined) {
      continue;
    }
    visit(cell, problems, problem);
  }
}

/** @sideEffect Numbers winning bodies even when they will not render and records missing targets. */
function numberCellMarks(
  cell: NotebookTextCell,
  marks: ResolvedTextMarks,
  sources: NotebookText['sources'],
  orderedCitations: NotebookText['citations'][number][],
  problems: TextProblem[],
  problem: ProblemWriter
): void {
  for (const mark of cell.marks) {
    if (mark.withinNote !== undefined && !checkOwnsNote(cell, mark.withinNote, marks.noteOwners)) {
      continue;
    }
    if (mark.kind === 'citation') {
      numberCitation(mark, marks, sources, orderedCitations, problems, problem);
    } else if (mark.kind === 'note-reference') {
      numberNoteReference(mark, marks, problems, problem);
    }
  }
}

/** @sideEffect Reserves each valid source's first-use number and records missing sources. */
function numberCitation(
  mark: Extract<PreparedTextTemplate['marks'][number], {kind: 'citation'}>,
  marks: ResolvedTextMarks,
  sources: NotebookText['sources'],
  orderedCitations: NotebookText['citations'][number][],
  problems: TextProblem[],
  problem: ProblemWriter
): void {
  const {citation} = mark;
  const source = sources.get(citation.key);
  if (source === undefined) {
    problems.push(
      problem(
        citation.keyFrom,
        citation.keyTo,
        'error',
        'missing-source',
        `Source "${citation.key}" is not in references.`
      )
    );
    return;
  }
  if (!marks.citations.has(citation.key)) {
    const number = marks.citations.size + 1;
    marks.citations.set(citation.key, number);
    orderedCitations.push({number, source: source.record});
  }
}

/** @sideEffect Reserves each defined note's first-use number and records missing notes. */
function numberNoteReference(
  mark: Extract<PreparedTextTemplate['marks'][number], {kind: 'note-reference'}>,
  marks: ResolvedTextMarks,
  problems: TextProblem[],
  problem: ProblemWriter
): void {
  if (!marks.noteOwners.has(mark.id)) {
    problems.push(problem(mark.from, mark.to, 'error', 'missing-note', `Note "${mark.id}" is not defined.`));
    return;
  }
  const number = marks.notes.get(mark.id) ?? marks.notes.size + 1;
  marks.notes.set(mark.id, number);
}

/** @sideEffect Records visible backlinks and unused definitions after all note numbers are known. */
function finishCellNotes(
  cell: NotebookTextCell,
  marks: ResolvedTextMarks,
  problems: TextProblem[],
  problem: ProblemWriter
): void {
  for (const mark of cell.marks) {
    if (mark.kind === 'note-reference') {
      appendVisibleBacklink(cell, mark, marks);
      continue;
    }
    if (mark.kind !== 'note-definition') {
      continue;
    }
    const note = cell.notes[mark.definitionIndex];
    if (
      note !== undefined &&
      !marks.notes.has(note.id) &&
      checkOwnsNote(cell, mark.definitionIndex, marks.noteOwners)
    ) {
      problems.push(
        problem(mark.idFrom, mark.idTo, 'warning', 'unused-note', `Note "${note.id}" is not referenced.`)
      );
    }
  }
}

function computeReferenceProblems(
  references: {readonly source: string; readonly parsed: ParsedBibtex},
  citations: TextMarks['citations']
): readonly TextProblem[] {
  const referenceProblem = createProblemWriter(references.source);
  return [
    ...references.parsed.problems.map(problem =>
      referenceProblem(problem.from, problem.to, 'error', 'invalid-reference', problem.message)
    ),
    ...references.parsed.entries.flatMap(entry =>
      citations.has(entry.record.key)
        ? []
        : [
            referenceProblem(
              entry.keyFrom,
              entry.keyTo,
              'warning',
              'unused-source',
              `Source "${entry.record.key}" is not cited.`
            )
          ]
    )
  ].toSorted((left, right) => left.from - right.from);
}

function checkOwnsNote(
  cell: NotebookTextCell,
  definitionIndex: number,
  owners: ResolvedTextMarks['noteOwners']
): boolean {
  const note = cell.notes[definitionIndex];
  const owner = note === undefined ? undefined : owners.get(note.id);
  return owner?.anchorPrefix === cell.anchorPrefix && owner.definitionIndex === definitionIndex;
}

/** @sideEffect Records backlinks only for references in rendered note bodies or ordinary prose. */
function appendVisibleBacklink(
  cell: NotebookTextCell,
  mark: Extract<PreparedTextTemplate['marks'][number], {kind: 'note-reference'}>,
  marks: ResolvedTextMarks
): void {
  const number = marks.notes.get(mark.id);
  if (number === undefined) {
    return;
  }
  if (mark.withinNote !== undefined) {
    const note = cell.notes[mark.withinNote];
    if (
      note === undefined ||
      !marks.notes.has(note.id) ||
      !checkOwnsNote(cell, mark.withinNote, marks.noteOwners)
    ) {
      return;
    }
  }
  const backlink = {
    targetId: computeTextNoteReferenceId(cell.anchorPrefix, number, mark.occurrence, marks.idPrefix),
    label: `Back to note ${number}, reference ${mark.occurrence}`
  };
  const backlinks = marks.noteBacklinks.get(mark.id);
  if (backlinks === undefined) {
    marks.noteBacklinks.set(mark.id, [backlink]);
  } else {
    backlinks.push(backlink);
  }
}

function createProblemWriter(source: string): ProblemWriter {
  const lineStarts = [0];
  for (const match of source.matchAll(/\r\n?|\n/g)) {
    lineStarts.push(match.index + match[0].length);
  }
  return (from, to, severity, code, message) => {
    const lineIndex = findLine(lineStarts, from, 0, lineStarts.length);
    return {
      from,
      to,
      line: lineIndex + 1,
      column: from - (lineStarts[lineIndex] ?? 0) + 1,
      severity,
      code,
      message,
      isTypeError: false
    };
  };
}

function findLine(starts: readonly number[], offset: number, low: number, high: number): number {
  if (low + 1 >= high) {
    return low;
  }
  const middle = Math.floor((low + high) / 2);
  if ((starts[middle] ?? 0) <= offset) {
    return findLine(starts, offset, middle, high);
  }
  return findLine(starts, offset, low, middle);
}
