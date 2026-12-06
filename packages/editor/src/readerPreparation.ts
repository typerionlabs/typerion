import type {BuildResult} from '@typerionlabs/compiler';
import {checkStopsPublish} from '@typerionlabs/compiler/run-problems';
import type {Notebook} from '@typerionlabs/format';
import {isTextCell} from '@typerionlabs/format/languages';
import {computeNotebookText} from '@typerionlabs/format/notebook-text';
import type {NotebookTextCell} from '@typerionlabs/format/notebook-text';
import type {TextMarks} from '@typerionlabs/format/notebook-text';
import {parseBibtex} from '@typerionlabs/format/references';
import type {PreparedTextMark, PreparedTextTemplate, TextSlot} from '@typerionlabs/format/text-preparation';
import type {ReaderImports, RunDependencies} from '@typerionlabs/runtime';
import {readerImportsSchema} from '@typerionlabs/runtime/schemas';
import {formatFileSize, roundFileSize} from '@typerionlabs/ui/fileSize';
import * as v from 'valibot';

import {
  listReaderProblems,
  computeCellProblems,
  listNamedProblems,
  mergeCellProblems
} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {computeDiagramProblems} from '#/diagramDiagnostics.ts';
import {readReaderPage} from '#/readerPage.ts';
import {readRunSources} from '#/readerProgram.ts';
import {describeRunStop, planRun} from '#/runPlan.ts';
import type {RunSources} from '#/runStates.ts';
import {resolveHeadingIds} from '#/textTemplate.ts';
import type {DiagramProblem} from '#/textTemplate.ts';
import type {
  ArticleCell,
  ArticleText,
  NotebookReaderSource,
  ReaderMarks,
  ReaderNoteMark,
  ReaderProblem,
  ReaderSlot,
  ReaderTemplate
} from '#/types/reader.ts';

/*
 * Constants.
 */

const NO_PROBLEMS: readonly CellProblem[] = [];

/**
 * The most notebooks a prepared reader imports, transitive ones included, and the most code they bring
 * between them, so a page and the request that carries it stay small. The code is judged at the
 * precision its size is shown, so a refusal never shows the limit itself as what passed it.
 */
export const MAX_READER_IMPORTED_NOTEBOOKS = 32;
export const MAX_READER_IMPORT_BYTES = 2_000_000;

const IMPORT_BOUND = `A published notebook can import at most ${MAX_READER_IMPORTED_NOTEBOOKS} notebooks and ${formatFileSize(MAX_READER_IMPORT_BYTES)} of their code.`;

/**
 * Why a notebook can't be prepared for readers, in a sentence its author can act on, as distinct from a
 * failure on the host's side.
 */
export class NotebookReaderRefusal extends Error {
  override readonly name = 'NotebookReaderRefusal';
}

/**
 * Prepare a reader from the build of this exact notebook, before shipping either to the browser. A
 * reader is what a publish ships, so any error that stops a publish refuses it, as does a Graphviz
 * diagram that won't draw.
 * @sideEffect Loads prose renderers only for the notebook's Markdown, and Graphviz only for its diagrams.
 */
export async function prepareNotebookReader({
  notebook,
  build,
  idPrefix
}: {
  notebook: Notebook;
  build: BuildResult;
  idPrefix?: string;
}): Promise<NotebookReaderSource> {
  if (build.problems.some(checkStopsPublish)) {
    throw new NotebookReaderRefusal(describeRunStop(build.problems));
  }
  const program = await planRun({kind: 'checked', result: build}, notebook, 'captured', 'every cell');
  if (program.kind === 'blocked') {
    throw new NotebookReaderRefusal(program.reason);
  }
  const imports = checkImports(program.imports);
  await refuseUndrawnDiagrams(notebook.cells);
  const cells = notebook.cells.map(cell => ({id: cell.name, cell}));
  const text = await prepareArticleText({cells, references: notebook.references, idPrefix});
  const problems = new Map<string, readonly ReaderProblem[]>();
  for (const cell of notebook.cells) {
    const hasCompileProblems = build.problems.some(
      problem => problem.kind === 'cell' && problem.cell === cell.name
    );
    const compiled = hasCompileProblems
      ? computeCellProblems(build.problems, cell.name, cell.source)
      : NO_PROBLEMS;
    const prose = text.notebook.cells.get(cell.name)?.problems ?? NO_PROBLEMS;
    const combined = listNamedProblems(mergeCellProblems(compiled, prose));
    if (combined.length > 0) {
      problems.set(cell.name, combined);
    }
  }
  const sources = await readRunSources(notebook.cells, text.templates);
  return {
    page: readReaderPage(notebook),
    program: composeProgram(program.cells, Object.fromEntries(program.moduleUrlByPackage), imports),
    ...readReaderParts({text, sources, problems})
  };
}

/*
 * Helpers.
 */

/** Prepare trusted prose before an article's first paint, without evaluating live expressions. */
export async function prepareArticleText({
  cells,
  references,
  idPrefix,
  previous
}: {
  cells: readonly ArticleCell[];
  references: string;
  idPrefix?: string;
  previous?: ReadonlyMap<string, PreparedTextTemplate>;
}): Promise<ArticleText> {
  // Hidden prose still participates in notebook-wide numbering, as it does in the author view.
  const textCells = cells.filter(({cell}) => isTextCell(cell));
  const entries = await Promise.all(
    textCells.map(async ({id, cell}) => {
      const cached = previous?.get(id);
      if (cached?.source === cell.source) {
        return [id, cached] as const;
      }
      try {
        // Prepared readers must not load the Markdown or math rendering chunks.
        const {renderTextTemplate} = await import('#/textRendering.ts');
        return [id, await renderTextTemplate(cell.source)] as const;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Text in cell "${cell.name}" could not be prepared: ${message}`, {cause: error});
      }
    })
  );
  const templates = new Map(entries);
  const metadata: readonly NotebookTextCell[] = entries.map(([id, template]) => ({
    id,
    anchorPrefix: id,
    source: template.source,
    marks: template.marks,
    notes: template.notes,
    headings: template.headings
  }));
  return {
    templates,
    notebook: computeNotebookText({
      cells: metadata,
      references: {source: references, parsed: parseBibtex(references)},
      idPrefix
    })
  };
}

/**
 * A reader's text, run sources and problems from an author's, as plain JSON holding only what a reader
 * renders. The author's per-cell text, bibliography spans, formula drawings and other marks stay behind.
 */
export function readReaderParts({
  text,
  sources,
  problems
}: {
  readonly text: ArticleText;
  readonly sources: RunSources;
  readonly problems: ReadonlyMap<string, readonly ReaderProblem[]>;
}): Pick<NotebookReaderSource, 'text' | 'sources' | 'problems'> {
  const {marks, citations, referenceProblems} = text.notebook;
  return {
    text: {
      templates: Object.fromEntries(
        [...text.templates].map(([id, template]) => [
          id,
          readReaderTemplate(template, text.notebook.marks.headingIds?.get(id))
        ])
      ),
      notebook: {
        marks: readReaderMarks(marks),
        citations: citations.map(({number, source}) => ({number, source: omitAbsentKeys(source)})),
        referenceProblems: listReaderProblems(referenceProblems).map(readReaderProblem)
      }
    },
    sources: readRecord(sources, ({expressions}) => ({expressions})),
    problems: readRecord(problems, cellProblems => listReaderProblems(cellProblems).map(readReaderProblem))
  };
}

function readReaderTemplate(
  {source, html, slots, marks, notes}: PreparedTextTemplate,
  headingIds: readonly string[] | undefined
): ReaderTemplate {
  return {
    source,
    html: resolveHeadingIds(html, headingIds),
    slots: slots.map(readReaderSlot),
    marks: marks.flatMap(readReaderNoteMark),
    notes: notes.map(note => ({id: note.id, html: resolveHeadingIds(note.html, headingIds)}))
  };
}

/** A slot as a reader fills it. A formula's text form is only for a fallback a reader never draws. */
function readReaderSlot(slot: TextSlot): ReaderSlot {
  if ('citations' in slot) {
    return {citations: slot.citations.map(({key, locator}) => omitAbsentKeys({key, locator}))};
  }
  if ('formula' in slot) {
    const {formula, isStale, problem} = slot;
    return omitAbsentKeys({formula, isStale, problem});
  }
  if ('diagram' in slot) {
    return {diagram: omitAbsentKeys(slot.diagram)};
  }
  return slot;
}

/** A note reference, the one mark a reader reads. Citations and note definitions stay behind. */
function readReaderNoteMark(mark: PreparedTextMark): readonly ReaderNoteMark[] {
  if (mark.kind !== 'note-reference') {
    return [];
  }
  const {kind, id, occurrence, withinNote} = mark;
  return [omitAbsentKeys({kind, id, occurrence, withinNote})];
}

function readReaderMarks({citations, notes, idPrefix, noteOwners, noteBacklinks}: TextMarks): ReaderMarks {
  return omitAbsentKeys({
    citations: Object.fromEntries(citations),
    notes: Object.fromEntries(notes),
    idPrefix,
    noteOwners: readOptionalRecord(noteOwners),
    noteBacklinks: readOptionalRecord(noteBacklinks)
  });
}

/** A problem as a reader shows it, without the fixes, spans and kinds only an author's view uses. */
function readReaderProblem({from, line, column, message, code}: ReaderProblem): ReaderProblem {
  return omitAbsentKeys({from, line, column, message, code});
}

function readRecord<Value, Read>(
  map: ReadonlyMap<string, Value>,
  read: (value: Value) => Read
): Record<string, Read> {
  return Object.fromEntries([...map].map(([key, value]) => [key, read(value)]));
}

function readOptionalRecord<Value>(
  map: ReadonlyMap<string, Value> | undefined
): Record<string, Value> | undefined {
  if (map === undefined) {
    return undefined;
  }
  return Object.fromEntries(map);
}

/** `value` without its keys that hold `undefined`, so JSON reads it back exactly as it was written. */
function omitAbsentKeys<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, inner]) => inner !== undefined)) as T;
}

/** A notebook that imports nothing has no `imports` at all, so it reads as one prepared before them. */
function composeProgram(
  cells: NotebookReaderSource['program']['cells'],
  moduleUrlByPackage: NotebookReaderSource['program']['moduleUrlByPackage'],
  imports: ReaderImports | undefined
): NotebookReaderSource['program'] {
  if (imports === undefined) {
    return {cells, moduleUrlByPackage};
  }
  return {cells, moduleUrlByPackage, imports};
}

/**
 * @throws {NotebookReaderRefusal} When the notebooks it imports, or their code, pass the bound, naming
 * the one passed.
 * @throws When the captured graph isn't one the runtime takes, which only a compiler fault makes.
 * @returns The imports as a stored reader build holds them.
 */
function checkImports(captured: RunDependencies | undefined): ReaderImports | undefined {
  if (captured === undefined) {
    return undefined;
  }
  const parsed = v.safeParse(readerImportsSchema, captured);
  if (!parsed.success) {
    throw new Error(`The build captured imports the runtime refuses: ${describeIssue(parsed.issues[0])}`);
  }
  const imports = parsed.output;
  const count = imports.notebooks.length;
  if (count > MAX_READER_IMPORTED_NOTEBOOKS) {
    throw new NotebookReaderRefusal(`${IMPORT_BOUND} This one imports ${count} notebooks.`);
  }
  const bytes = countImportedCode(imports);
  if (roundFileSize(bytes) > MAX_READER_IMPORT_BYTES) {
    throw new NotebookReaderRefusal(`${IMPORT_BOUND} This one imports ${formatFileSize(bytes)}.`);
  }
  return imports;
}

/** An issue's message, led by the backticked path to the entry it is about when it has one. */
function describeIssue(issue: v.BaseIssue<unknown>): string {
  const path = v.getDotPath(issue);
  return path === undefined ? issue.message : `\`${path}\` ${issue.message}`;
}

/**
 * The imported code a page carries, in UTF-8 bytes: each
 * module's JavaScript, and each Python or R cell's source.
 */
function countImportedCode(imports: ReaderImports): number {
  const encoder = new TextEncoder();
  const sources = imports.notebooks.flatMap(notebook =>
    notebook.cells.flatMap(cell => ('source' in cell ? [cell.source] : []))
  );
  return [...imports.modules.map(module => module.javascript), ...sources].reduce(
    (total, code) => total + encoder.encode(code).length,
    0
  );
}

/**
 * Refuses a notebook with a Graphviz diagram that won't draw, in the words its editor marks it with,
 * naming the first and counting the rest. Mermaid lays out only in a browser's DOM, so its diagrams are
 * left to the editor's check.
 * @sideEffect Starts Graphviz when a text cell holds a Graphviz diagram.
 */
async function refuseUndrawnDiagrams(cells: Notebook['cells']): Promise<void> {
  const found = await Promise.all(
    cells
      .filter(cell => isTextCell(cell))
      .map(async cell => {
        const problems = await computeDiagramProblems(cell.source, checkGraphvizHere);
        return problems.flatMap(problem =>
          problem.severity === 'error' ? [{cellName: cell.name, message: problem.message}] : []
        );
      })
  );
  const [first, ...rest] = found.flat();
  if (first === undefined) {
    return;
  }
  const named = `\`${first.cellName}\` has a diagram that won’t draw: ${first.message}`;
  if (rest.length === 0) {
    throw new NotebookReaderRefusal(named);
  }
  const more = rest.length === 1 ? 'One more diagram' : `${rest.length} more diagrams`;
  throw new NotebookReaderRefusal(`${named} ${more} won’t draw either.`);
}

/**
 * Why Graphviz can't draw `source`, drawn in this process. Throws when Graphviz itself failed, which says
 * nothing of the diagram.
 * @sideEffect Starts Graphviz for a Graphviz diagram.
 */
async function checkGraphvizHere(
  language: 'mermaid' | 'dot',
  source: string
): Promise<DiagramProblem | undefined> {
  switch (language) {
    case 'mermaid':
      return undefined;
    case 'dot':
      break;
    default:
      throw new Error(`Unknown diagram syntax: ${String(language satisfies never)}`);
  }
  const {renderDot} = await import('#/dotRender.ts');
  const reply = await renderDot({source, theme: 'light'});
  if (reply.type === 'unavailable') {
    throw new Error(reply.problem);
  }
  return reply.type === 'problem' ? {problem: reply.problem, line: reply.line} : undefined;
}
