import type {BuildResult} from '@typerionlabs/compiler';
import type {Notebook} from '@typerionlabs/format';
import {parseBibtex} from '@typerionlabs/format/references';

import {computeCellProblems, mergeCellProblems} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {computeNotebookText} from '#/notebookText.ts';
import type {NotebookTextCell} from '#/notebookText.ts';
import {readRunSources} from '#/readerSession.ts';
import {planRun} from '#/runPlan.ts';
import type {PreparedTextTemplate} from '#/textTemplate.ts';
import type {ArticleCell, ArticleText, NotebookReaderSource} from '#/types/reader.ts';

/*
 * Constants.
 */

const NO_PROBLEMS: readonly CellProblem[] = [];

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
  const program = planRun({kind: 'checked', result: build}, notebook, 'left out');
  if (program.kind === 'blocked') {
    throw new Error(program.reason);
  }
  const cells = notebook.cells.map(cell => ({id: cell.name, cell}));
  const text = await prepareArticleText({cells, references: notebook.references, idPrefix});
  const problems = new Map<string, readonly CellProblem[]>();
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
      problems.set(cell.name, combined);
    }
  }
  return {
    notebook,
    program: {cells: program.cells, moduleUrlByPackage: program.moduleUrlByPackage},
    text,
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
