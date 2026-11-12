import type {BuildResult} from '@typerionlabs/compiler';
import type {Notebook} from '@typerionlabs/format';
import {parseBibtex} from '@typerionlabs/format/references';
import type {ReaderImports, RunDependencies} from '@typerionlabs/runtime';
import {readerImportsSchema} from '@typerionlabs/runtime/schemas';
import {formatFileSize, roundFileSize} from '@typerionlabs/ui/fileSize';
import * as v from 'valibot';

import {computeCellProblems, mergeCellProblems} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {computeNotebookText} from '#/notebookText.ts';
import type {NotebookTextCell} from '#/notebookText.ts';
import {readReaderPage} from '#/readerPage.ts';
import {readRunSources} from '#/readerSession.ts';
import {planRun} from '#/runPlan.ts';
import type {PreparedTextTemplate} from '#/textTemplate.ts';
import type {
  ArticleCell,
  ArticleText,
  NotebookReaderSource,
  ReaderProblem,
  ReaderText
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
 * Prepare a reader from the build of this exact notebook, before shipping either to the browser.
 * @sideEffect Loads prose renderers only for the notebook's Markdown.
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
  const program = planRun({kind: 'checked', result: build}, notebook, 'captured');
  if (program.kind === 'blocked') {
    throw new NotebookReaderRefusal(program.reason);
  }
  const imports = checkImports(program.imports);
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
    const combined = mergeCellProblems(compiled, prose);
    if (combined.length > 0) {
      problems.set(cell.name, combined.map(readReaderProblem));
    }
  }
  return {
    page: readReaderPage(notebook),
    program: composeProgram(program.cells, program.moduleUrlByPackage, imports),
    text: readReaderText(text),
    sources: await readRunSources(notebook.cells, text.templates),
    problems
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
  const textCells = cells.filter(({cell}) => cell.language === 'md');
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
    notes: template.notes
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

/** Only what a reader renders: the author's own per-cell text and bibliography spans stay behind. */
function readReaderText(text: ArticleText): ReaderText {
  const {marks, citations, referenceProblems} = text.notebook;
  return {
    templates: text.templates,
    notebook: {marks, citations, referenceProblems: referenceProblems.map(readReaderProblem)}
  };
}

/** A problem as a reader shows it, without the fixes, spans and kinds only an author's view uses. */
function readReaderProblem({from, line, column, message, code}: CellProblem): ReaderProblem {
  return {from, line, column, message, code};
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
    notebook.cells.flatMap(cell => (cell.language === 'python' || cell.language === 'r' ? [cell.source] : []))
  );
  return [...imports.modules.map(module => module.javascript), ...sources].reduce(
    (total, code) => total + encoder.encode(code).length,
    0
  );
}
