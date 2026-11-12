import {findShareDefinition} from '@typerionlabs/format/cells';

import {buildNotebook} from '#/buildNotebook.ts';
import {readCompilers} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import {readEmittedModule} from '#/emittedJavaScript.ts';
import {answerLanguageQuestion, answerSharedSymbol} from '#/languageService.ts';
import {computeNotebookExportCatalog} from '#/notebookExportCatalog.ts';
import {computeNotebookProgram} from '#/notebookProgram.ts';
import {answerRDefinition} from '#/rDefinition.ts';
import {readSqlCompletionCatalog} from '#/sqlCompletionCatalog.ts';
import type {CheckerPort, CheckerRequest, LanguageAnswer, LanguageQuestion} from '#/types/checker.ts';
import type {DependencyResolution, DependencyResolver} from '#/types/compile.ts';
import type {PythonSharedTypes} from '#/types/python.ts';
import {describeUnfollowedReaders, listRReaders} from '#/unfollowedReaders.ts';
import type {RReader} from '#/unfollowedReaders.ts';

/**
 * Answers the page's checks and language questions from inside the worker. A compiler load that failed
 * is retried on the next check, so a dropped connection doesn't end checking for the page.
 * @sideEffect Listens on `port`, and loads the compilers once a check or question arrives.
 */
export function serveNotebookChecker(
  port: CheckerPort,
  loadTools: (reportProgress: () => void) => Promise<CompileTools>
): void {
  const reportProgress = (): void => {
    port.postMessage({kind: 'progress'});
  };
  // `let` because a failed load is dropped, so the next check loads again.
  let tools: Promise<CompileTools> | undefined;
  const readTools = (): Promise<CompileTools> => {
    if (tools !== undefined) {
      return tools;
    }
    const loading = loadTools(reportProgress);
    tools = loading;
    loading.catch(() => {
      if (tools === loading) {
        tools = undefined;
      }
    });
    return loading;
  };
  const resolvers = new Map<number, (resolution: DependencyResolution) => void>();
  // `let` because each question to the page takes the next id.
  let nextResolveId = 0;
  const resolve: DependencyResolver = (specifier, pinnedHash) => {
    const id = nextResolveId;
    nextResolveId += 1;
    port.postMessage({kind: 'resolve', id, specifier, pinnedHash});
    return new Promise(settle => resolvers.set(id, settle));
  };
  const check = async (request: Extract<CheckerRequest, {kind: 'check'}>): Promise<void> => {
    try {
      const result = await buildNotebook(await readTools(), request.notebook, resolve, {
        imports: request.importPolicy
      });
      port.postMessage({kind: 'checked', id: request.id, result});
    } catch (error) {
      port.postMessage({kind: 'crashed', id: request.id, message: describeError(error)});
    }
  };
  const ask = async (request: Extract<CheckerRequest, {kind: 'ask'}>): Promise<void> => {
    try {
      const current = await readTools();
      const cell = request.question.notebook.cells.find(
        candidate => candidate.name === request.question.cell
      );
      const answer = await askCell(current, request.question, cell?.language);
      port.postMessage({kind: 'answered', id: request.id, answer});
    } catch (error) {
      port.postMessage({kind: 'crashed', id: request.id, message: describeError(error)});
    }
  };
  const sqlCatalog = async (request: Extract<CheckerRequest, {kind: 'sqlCatalog'}>): Promise<void> => {
    try {
      const current = await readTools();
      const compilers = readCompilers(current);
      const pythonTypes = await compilers.checkPython(request.notebook);
      const program = computeNotebookProgram(request.notebook.cells, [], pythonTypes);
      const checked = await compilers.checkImportDiscovery(program.files);
      const modules = new Map(
        program.cells.map(cell => {
          const javascript = checked.emitted.get(cell.emittedPath);
          return [cell.name, javascript === undefined ? undefined : readEmittedModule(javascript)] as const;
        })
      );
      const exports = computeNotebookExportCatalog(request.notebook.cells, modules, new Map(), []).cells;
      const value = readSqlCompletionCatalog(request.notebook, request.cell, exports, pythonTypes);
      port.postMessage({kind: 'sqlCatalog', id: request.id, value});
    } catch (error) {
      port.postMessage({kind: 'crashed', id: request.id, message: describeError(error)});
    }
  };
  port.addEventListener('message', ({data}) => {
    if (data.kind === 'check') {
      void check(data);
      return;
    }
    if (data.kind === 'ask') {
      void ask(data);
      return;
    }
    if (data.kind === 'sqlCatalog') {
      void sqlCatalog(data);
      return;
    }
    resolvers.get(data.id)?.(data.resolution);
    resolvers.delete(data.id);
  });
}

/*
 * Helpers.
 */

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * A cell's question, asked of its language's checker. R has none, so only where a name is defined answers.
 */
async function askCell(
  tools: CompileTools,
  question: LanguageQuestion,
  language: string | undefined
): Promise<LanguageAnswer> {
  if (language === 'py') {
    return askPythonCell(tools, question);
  }
  if (language === 'r' && question.feature === 'definition') {
    return {
      feature: 'definition',
      value: answerRDefinition(question.notebook, question.cell, question.offset)
    };
  }
  return askCodeCell(tools, question);
}

/**
 * A Python cell's question. A rename or a search for a name the cell shares follows it into the
 * TypeScript cells and queries that read it, so every language renames or finds it at once.
 */
async function askPythonCell(tools: CompileTools, question: LanguageQuestion): Promise<LanguageAnswer> {
  const compilers = readCompilers(tools);
  if (question.feature !== 'rename' && question.feature !== 'references') {
    return compilers.askPython(question);
  }
  const {answer, shared} = await compilers.askPythonSymbol(question);
  if (shared === undefined) {
    return answer;
  }
  const other = answerSharedSymbol(tools, question, shared, await compilers.checkPython(question.notebook));
  const readers = listRReaders(question.notebook.cells, shared.cell, shared.name);
  return mergeAnswers(question, answer, withReaders(question, other, readers));
}

/**
 * A TypeScript or text cell's question. A rename or a search for a TypeScript cell's export follows
 * it into the Python cells that read it, and a rename refuses where an R cell reads it, since no
 * checker follows R.
 */
async function askCodeCell(tools: CompileTools, question: LanguageQuestion): Promise<LanguageAnswer> {
  const compilers = readCompilers(tools);
  const pythonTypes = await compilers.checkPython(question.notebook);
  if (question.feature !== 'rename' && question.feature !== 'references') {
    return answerLanguageQuestion(tools, question, pythonTypes);
  }
  // A name a Python cell shares is asked about where Python writes it, so the search or rename reaches
  // every language from whichever cell it starts in.
  const shared = readPythonShareAt(tools, question, pythonTypes);
  if (shared !== undefined) {
    return askPythonCell(tools, {...question, ...shared});
  }
  const answer = answerLanguageQuestion(tools, question, pythonTypes);
  const exported = readExportAt(tools, question, pythonTypes);
  if (exported === undefined) {
    return answer;
  }
  const importers = await compilers.askPythonImporters(question.notebook, exported.cell, exported.name);
  const readers = listRReaders(question.notebook.cells, exported.cell, exported.name);
  const own = withReaders(question, answer, readers);
  if (question.feature === 'references') {
    return mergeAnswers(question, own, {
      feature: 'references',
      value: {places: importers, firstReads: [], unlisted: []}
    });
  }
  const changes = importers.map(({cell, source, spans}) => ({
    cell,
    source,
    edits: spans.map(span => ({...span, insert: question.newName}))
  }));
  return mergeAnswers(question, own, {feature: 'rename', value: {kind: 'renamed', changes}});
}

/**
 * An answer that takes in every R cell reading its name, which no checker follows, in the notebook's
 * order. A search lists each once, where it first reads the name, and a rename refuses for them, with
 * its own unfollowed readers. Any other refusal stands as it is.
 */
function withReaders(
  question: LanguageQuestion,
  answer: LanguageAnswer,
  readers: readonly RReader[]
): LanguageAnswer {
  if (answer.feature === 'references') {
    const firstReads = readers.map(({cell, source, span}) => ({cell, source, spans: [span]}));
    return mergeAnswers(question, answer, {
      feature: 'references',
      value: {places: [], firstReads, unlisted: []}
    });
  }
  if (
    answer.feature !== 'rename' ||
    (answer.value.kind === 'refused' && answer.value.unfollowed === undefined)
  ) {
    return answer;
  }
  const order = question.notebook.cells.map(cell => cell.name);
  const own = answer.value.kind === 'refused' ? (answer.value.unfollowed ?? []) : [];
  const unfollowed = [...own, ...readers.map(({cell, kind}) => ({cell, kind}))].toSorted(
    (left, right) => order.indexOf(left.cell) - order.indexOf(right.cell)
  );
  const reason = describeUnfollowedReaders(unfollowed);
  return reason === undefined ? answer : {feature: 'rename', value: {kind: 'refused', reason, unfollowed}};
}

/** The TypeScript cell and the name it defines at the question's place, when it defines one there. */
function readExportAt(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  pythonTypes: PythonSharedTypes | undefined
): {readonly cell: string; readonly name: string} | undefined {
  const definition = answerLanguageQuestion(
    tools,
    {feature: 'definition', notebook: question.notebook, cell: question.cell, offset: question.offset},
    pythonTypes
  );
  const target = definition.feature === 'definition' ? definition.value[0] : undefined;
  const owner = question.notebook.cells.find(cell => target?.kind === 'cell' && cell.name === target.cell);
  if (target?.kind !== 'cell' || owner?.language !== 'ts') {
    return undefined;
  }
  return {cell: owner.name, name: owner.source.slice(target.from, target.to)};
}

/** The Python cell and the place it writes the name TypeScript reads at the question's place, if any. */
function readPythonShareAt(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  pythonTypes: PythonSharedTypes | undefined
): {readonly cell: string; readonly offset: number} | undefined {
  const definition = answerLanguageQuestion(
    tools,
    {feature: 'definition', notebook: question.notebook, cell: question.cell, offset: question.offset},
    pythonTypes
  );
  const target = definition.feature === 'definition' ? definition.value[0] : undefined;
  const owner = question.notebook.cells.find(cell => target?.kind === 'export' && cell.name === target.cell);
  if (target?.kind !== 'export' || target.name === undefined || owner?.language !== 'py') {
    return undefined;
  }
  const written = findShareDefinition(owner.source, target.name);
  return written === undefined ? undefined : {cell: owner.name, offset: written.from};
}

/** One language's answer joined with another's, in the notebook's order. A refusal from either refuses. */
function mergeAnswers(
  question: LanguageQuestion,
  first: LanguageAnswer,
  second: LanguageAnswer
): LanguageAnswer {
  const order = new Map(question.notebook.cells.map((cell, index) => [cell.name, index]));
  const byOrder = (left: {readonly cell: string}, right: {readonly cell: string}): number =>
    (order.get(left.cell) ?? 0) - (order.get(right.cell) ?? 0);
  if (first.feature === 'references' && second.feature === 'references') {
    const unlisted = [...first.value.unlisted, ...second.value.unlisted].filter(
      (reader, index, all) => all.findIndex(other => other.cell === reader.cell) === index
    );
    return {
      feature: 'references',
      value: {
        places: [...first.value.places, ...second.value.places].toSorted(byOrder),
        firstReads: [...first.value.firstReads, ...second.value.firstReads].toSorted(byOrder),
        unlisted: unlisted.toSorted(byOrder)
      }
    };
  }
  if (first.feature !== 'rename' || second.feature !== 'rename') {
    return first;
  }
  if (first.value.kind === 'refused') {
    return first;
  }
  if (second.value.kind === 'refused') {
    return second;
  }
  return {
    feature: 'rename',
    value: {kind: 'renamed', changes: [...first.value.changes, ...second.value.changes].toSorted(byOrder)}
  };
}
