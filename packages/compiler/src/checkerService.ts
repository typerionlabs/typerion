import {findShareDefinition} from '@typerionlabs/format/cells';
import {isQueryCell, isTextCell} from '@typerionlabs/format/languages';
import type {CellLanguage} from '@typerionlabs/format/languages';

import {buildNotebook} from '#/buildNotebook.ts';
import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import {readCompilers} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import {readEmittedModule} from '#/emittedJavaScript.ts';
import {answerLanguageQuestion, answerSharedSymbol, answerSqlImport} from '#/languageService.ts';
import {computeNotebookExportCatalog} from '#/notebookExportCatalog.ts';
import {computeNotebookProgram} from '#/notebookProgram.ts';
import {PythonCellStackError} from '#/pythonStackError.ts';
import {answerRDefinition} from '#/rDefinition.ts';
import {describeOutsideRefusal} from '#/rename.ts';
import {describeRenameCollision} from '#/renameCollisions.ts';
import {compileSqlCell, findSqlImportOffset} from '#/sqlCells.ts';
import {readSqlCompletionCatalog} from '#/sqlCompletionCatalog.ts';
import {
  describeSqlRenameRefusal,
  describeSqlSymbol,
  findSqlColumnDefinition,
  readSqlSymbolAt
} from '#/sqlSymbols.ts';
import type {SqlReadCell, SqlSymbol} from '#/sqlSymbols.ts';
import type {CheckerPort, CheckerRequest, LanguageAnswer, LanguageQuestion} from '#/types/checker.ts';
import type {DependencyResolution, DependencyResolver} from '#/types/compile.ts';
import type {CellHover, CellOffset, DefinitionTarget} from '#/types/language.ts';
import type {PythonCheckRecovery, PythonSharedTypes} from '#/types/python.ts';
import {describeUnfollowedReaders, listRReaders} from '#/unfollowedReaders.ts';
import type {RReader} from '#/unfollowedReaders.ts';

/*
 * Types.
 */

/** A name a query reads from another cell: a table or a value. */
type SharedSymbolRead = Extract<SqlSymbol, {readonly kind: 'table' | 'value'}>;

/** A question the checker answers about a query's names. */
type SqlQuestion = Extract<LanguageQuestion, {readonly feature: SqlFeature}>;

type SqlFeature = 'hover' | 'definition' | 'references' | 'rename';

/** Asks the checker about a query's shared name where the query's module imports it, if it does. */
type AskAtImport = (feature: 'hover' | 'definition' | 'references') => Promise<LanguageAnswer | undefined>;

/*
 * Constants.
 */

const SQL_FEATURES: ReadonlySet<string> = new Set<SqlFeature>([
  'hover',
  'definition',
  'references',
  'rename'
]);

/**
 * Answers the page's checks and language questions from inside the worker. A compiler load that failed
 * is retried on the next check, so a dropped connection doesn't end checking for the page.
 * @sideEffect Listens on `port`, and loads the compilers once a check or question arrives.
 */
export function serveNotebookChecker(
  port: CheckerPort,
  loadTools: (reportProgress: () => void, recovery?: PythonCheckRecovery) => Promise<CompileTools>
): void {
  const reportProgress = (): void => {
    port.postMessage({kind: 'progress'});
  };
  const toolsByRecovery = new Map<string, Promise<CompileTools>>();
  const readTools = (recovery?: PythonCheckRecovery): Promise<CompileTools> => {
    const key = recovery === undefined ? '' : JSON.stringify(recovery);
    const known = toolsByRecovery.get(key);
    if (known !== undefined) {
      return known;
    }
    const loading = loadTools(reportProgress, recovery);
    toolsByRecovery.set(key, loading);
    loading.catch(() => {
      if (toolsByRecovery.get(key) === loading) {
        toolsByRecovery.delete(key);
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
  const reportFailure = (id: number, error: unknown): void => {
    const reply = {kind: 'crashed' as const, id, message: describeError(error)};
    port.postMessage(error instanceof PythonCellStackError ? {...reply, pythonCell: error.cell} : reply);
  };
  const check = async (request: Extract<CheckerRequest, {kind: 'check'}>): Promise<void> => {
    try {
      const current = await readTools(request.pythonRecovery);
      const startMs = performance.now();
      const result = await buildNotebook(current, request.notebook, resolve, {imports: request.importPolicy});
      port.postMessage({kind: 'checked', id: request.id, result, checkMs: performance.now() - startMs});
    } catch (error) {
      reportFailure(request.id, error);
    }
  };
  const ask = async (request: Extract<CheckerRequest, {kind: 'ask'}>): Promise<void> => {
    try {
      const current = await readTools(request.pythonRecovery);
      const cell = request.question.notebook.cells.find(
        candidate => candidate.name === request.question.cell
      );
      const answer = await askCell(current, request.question, cell?.language);
      const refusal =
        request.question.feature === 'rename' &&
        answer.feature === 'rename' &&
        answer.value.kind === 'renamed'
          ? describeRenameCollision(request.question.notebook, answer.value.changes, request.question.newName)
          : undefined;
      port.postMessage({
        kind: 'answered',
        id: request.id,
        answer:
          refusal === undefined ? answer : {feature: 'rename', value: {kind: 'refused', reason: refusal}}
      });
    } catch (error) {
      reportFailure(request.id, error);
    }
  };
  const sqlCatalog = async (request: Extract<CheckerRequest, {kind: 'sqlCatalog'}>): Promise<void> => {
    try {
      const current = await readTools(request.pythonRecovery);
      const compilers = readCompilers(current);
      const pythonTypes = await compilers.checkPython(request.notebook);
      const program = await computeNotebookProgram(
        request.notebook.cells,
        [],
        pythonTypes,
        compilers.readLuaTypes(request.notebook)
      );
      const checked = await compilers.checkImportDiscovery(program.files);
      const modules = new Map(
        program.cells.map(cell => {
          const javascript = checked.emitted.get(cell.emittedPath);
          return [cell.name, javascript === undefined ? undefined : readEmittedModule(javascript)] as const;
        })
      );
      const exports = (
        await computeNotebookExportCatalog(
          request.notebook.cells,
          modules,
          new Map(),
          [],
          program.sharedModules
        )
      ).cells;
      const value = await readSqlCompletionCatalog(request.notebook, request.cell, exports, pythonTypes);
      port.postMessage({kind: 'sqlCatalog', id: request.id, value});
    } catch (error) {
      reportFailure(request.id, error);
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
  language: CellLanguage | undefined
): Promise<LanguageAnswer> {
  if (language === undefined) {
    return askCodeCell(tools, question);
  }
  const backend = readWorkerQuestionBackend(CHECKING_LANGUAGES[language].features[question.feature]);
  switch (backend) {
    case 'python':
      return askPythonCell(tools, question);
    case 'lua':
      return askLuaCell(tools, question);
    case 'sql':
      return askSqlCell(tools, question);
    case 'r': {
      const definition = question as Extract<LanguageQuestion, {feature: 'definition'}>;
      return {
        feature: 'definition',
        value: answerRDefinition(definition.notebook, definition.cell, definition.offset)
      };
    }
    case 'typescript':
      return askCodeCell(tools, question);
    case undefined:
      // Unsupported questions keep the existing refusal from their checker.
      return CHECKING_LANGUAGES[language].checker === 'duckdb'
        ? askSqlCell(tools, question)
        : askCodeCell(tools, question);
    default:
      throw new Error(`Unknown question backend: ${String(backend satisfies never)}`);
  }
}

function readWorkerQuestionBackend(
  backend: (typeof CHECKING_LANGUAGES)[CellLanguage]['features'][LanguageQuestion['feature']]
): 'python' | 'lua' | 'sql' | 'r' | 'typescript' | undefined {
  switch (backend) {
    case 'python':
    case 'lua':
    case 'r':
    case undefined:
      return backend;
    case 'sql':
    case 'sqlCatalog':
      return 'sql';
    case 'r-editor':
    // A worker has no live R session, so it retains the source-only answer.
    case 'typescript':
      return 'typescript';
    default:
      throw new Error(`Unknown question backend: ${String(backend satisfies never)}`);
  }
}

/**
 * A SQL cell's question, answered in SQL's terms: a table, a value, a column or a function. A name
 * another cell shares is asked about where the query's module imports it, so the checker that knows
 * which cell defines it answers. A rename or a search for it starts where its cell defines it, so it
 * reaches every language that reads it, this query included.
 */
async function askSqlCell(tools: CompileTools, question: LanguageQuestion): Promise<LanguageAnswer> {
  if (!checkIsSqlQuestion(question)) {
    throw new Error("A query's completions come from its catalog, not the checker.");
  }
  const cell = question.notebook.cells.find(candidate => candidate.name === question.cell);
  if (cell === undefined) {
    throw new Error(`The notebook has no SQL cell named \`${question.cell}\` to ask about.`);
  }
  const symbol = readSqlSymbolAt(question.notebook.cells, question.cell, cell.source, question.offset);
  const pythonTypes = await readCompilers(tools).checkPython(question.notebook);
  const askAtImport = createImportAsker(tools, question, symbol, pythonTypes);
  if (question.feature === 'hover') {
    return {feature: 'hover', value: await answerSqlHover(symbol, askAtImport)};
  }
  if (question.feature === 'definition') {
    return answerSqlDefinition(symbol, askAtImport);
  }
  const refusal = question.feature === 'rename' ? describeSqlRenameRefusal(symbol) : undefined;
  if (refusal !== undefined) {
    return {feature: 'rename', value: {kind: 'refused', reason: refusal}};
  }
  return followSharedName(tools, question, symbol, askAtImport);
}

function checkIsSqlQuestion(question: LanguageQuestion): question is SqlQuestion {
  return SQL_FEATURES.has(question.feature);
}

/** Asks the checker where the query's module imports the shared name `symbol` reads, if it reads one. */
function createImportAsker(
  tools: CompileTools,
  question: SqlQuestion,
  symbol: SqlSymbol | undefined,
  pythonTypes: PythonSharedTypes | undefined
): AskAtImport {
  return async feature => {
    const offset = checkIsShared(symbol) ? readImportOffset(question, symbol) : undefined;
    if (offset === undefined) {
      return undefined;
    }
    const at = {feature, notebook: question.notebook, cell: question.cell, offset};
    return await answerSqlImport(tools, at, pythonTypes);
  };
}

async function answerSqlHover(
  symbol: SqlSymbol | undefined,
  askAtImport: AskAtImport
): Promise<CellHover | undefined> {
  if (symbol === undefined) {
    return undefined;
  }
  const typed = await askAtImport('hover');
  const typeHover = typed?.feature === 'hover' ? typed.value?.markdown : undefined;
  return {...symbol.span, markdown: describeSqlSymbol(symbol, typeHover)};
}

async function answerSqlDefinition(
  symbol: SqlSymbol | undefined,
  askAtImport: AskAtImport
): Promise<LanguageAnswer> {
  const own = readOwnDefinition(symbol);
  if (own !== undefined) {
    return {feature: 'definition', value: own};
  }
  return (await askAtImport('definition')) ?? {feature: 'definition', value: []};
}

/**
 * A rename or a search from a query, for a name another cell shares, asked where that cell writes it,
 * so it reaches every language that reads it. R has no checker to follow its names, so a search for an
 * R cell's name lists only the cells that read it from R's share.
 */
async function followSharedName(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  symbol: SqlSymbol | undefined,
  askAtImport: AskAtImport
): Promise<LanguageAnswer> {
  if (!checkIsShared(symbol) || readSharedName(symbol) === undefined) {
    return answerNothing(question.feature);
  }
  const features = CHECKING_LANGUAGES[readSymbolCell(symbol).language].features;
  if (features.definition !== undefined && features.references === undefined) {
    return (await askAtImport('references')) ?? answerNothing(question.feature);
  }
  const definition = await askAtImport('definition');
  const owner = await readOwnerOffset(question, definition);
  if (owner !== undefined) {
    return askCell(tools, {...question, cell: owner.cell, offset: owner.offset}, owner.language);
  }
  // A name from outside the notebook can't be renamed, but its readers here can still be listed.
  if (question.feature === 'references') {
    return (await askAtImport('references')) ?? answerNothing(question.feature);
  }
  return refuseOutside(definition);
}

/** A rename's refusal for a name the notebook doesn't define, saying where it comes from when known. */
function refuseOutside(definition: LanguageAnswer | undefined): LanguageAnswer {
  const target = definition?.feature === 'definition' ? definition.value[0] : undefined;
  if (target?.kind === 'node' || target?.kind === 'declaration') {
    return {feature: 'rename', value: {kind: 'refused', reason: describeOutsideRefusal(target)}};
  }
  return answerNothing('rename');
}

/** A rename's refusal, or a search's empty list, where a query names nothing another cell shares. */
function answerNothing(feature: 'rename' | 'references'): LanguageAnswer {
  if (feature === 'rename') {
    return {feature, value: {kind: 'refused', reason: describeSqlRenameRefusal(undefined) ?? ''}};
  }
  return {feature, value: {places: [], firstReads: [], unlisted: []}};
}

function checkIsShared(symbol: SqlSymbol | undefined): symbol is SharedSymbolRead {
  return symbol?.kind === 'table' || symbol?.kind === 'value';
}

/** Where a data or SQL cell makes the table or column a query names, which no checker needs to find. */
function readOwnDefinition(symbol: SqlSymbol | undefined): readonly DefinitionTarget[] | undefined {
  if (symbol === undefined || symbol.kind === 'function') {
    return [];
  }
  if (symbol.kind === 'column') {
    const span = findSqlColumnDefinition(symbol.table, symbol.column.name);
    return [{kind: 'cell', cell: symbol.table.cell.name, ...span}];
  }
  if (symbol.kind === 'table' && symbol.table.exportName === undefined) {
    return [{kind: 'cell', cell: symbol.table.cell.name, from: 0, to: 0}];
  }
  return undefined;
}

/** Where the query's module names the shared name `symbol` reads, for the checker to be asked there. */
function readImportOffset(question: CellOffset, symbol: SharedSymbolRead): number | undefined {
  const name = readSharedName(symbol);
  const index = question.notebook.cells.findIndex(candidate => candidate.name === question.cell);
  const cell = question.notebook.cells[index];
  if (name === undefined || !isQueryCell(cell)) {
    return undefined;
  }
  const namesAbove = question.notebook.cells
    .slice(0, index)
    .filter(above => !isTextCell(above))
    .map(above => above.name);
  const {typescript} = compileSqlCell(cell.source, cell.columns, namesAbove);
  return findSqlImportOffset(typescript, readSymbolCell(symbol).name, name);
}

/** `undefined` for a data or SQL cell's own table, which no other cell shares. */
function readSharedName(symbol: SharedSymbolRead): string | undefined {
  return symbol.kind === 'value' ? symbol.exportName : symbol.table.exportName;
}

function readSymbolCell(symbol: SharedSymbolRead): SqlReadCell {
  return symbol.kind === 'table' ? symbol.table.cell : symbol.cell;
}

/** Where the cell a definition names writes the name, as a question there would place it. */
async function readOwnerOffset(
  question: CellOffset,
  definition: LanguageAnswer | undefined
): Promise<{readonly cell: string; readonly offset: number; readonly language: CellLanguage} | undefined> {
  const target = definition?.feature === 'definition' ? definition.value[0] : undefined;
  const owner = question.notebook.cells.find(
    cell => (target?.kind === 'cell' || target?.kind === 'export') && cell.name === target.cell
  );
  if (owner === undefined || target === undefined) {
    return undefined;
  }
  const offset =
    target.kind === 'cell' ? target.from : await readShareOffset(owner.source, owner.language, target);
  return offset === undefined ? undefined : {cell: owner.name, offset, language: owner.language};
}

/** Where another kind of cell writes a name it shares, which TypeScript reads through Typerion's module. */
async function readShareOffset(
  source: string,
  language: CellLanguage,
  target: DefinitionTarget
): Promise<number | undefined> {
  const name = target.kind === 'export' ? target.name : undefined;
  if (name === undefined) {
    return undefined;
  }
  return (
    (await CHECKING_LANGUAGES[language].readRenameExports?.(source))?.find(entry => entry.name === name)
      ?.from ?? findShareDefinition(source, name)?.from
  );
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
  const other = await answerSharedSymbol(
    tools,
    question,
    shared,
    await compilers.checkPython(question.notebook)
  );
  const readers = listRReaders(question.notebook.cells, shared.cell, shared.name);
  const combined = mergeAnswers(question, answer, withReaders(question, other, readers));
  return addLuaImporters(tools, question, shared, combined);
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
    return await answerLanguageQuestion(tools, question, pythonTypes);
  }
  // A name a Python cell shares is asked about where Python writes it, so the search or rename reaches
  // every language from whichever cell it starts in.
  const shared = await readPythonShareAt(tools, question, pythonTypes);
  if (shared !== undefined) {
    return askPythonCell(tools, {...question, ...shared});
  }
  const luaDefinition = await readLuaExportDefinition(tools, question, pythonTypes);
  if (luaDefinition !== undefined) {
    return askLuaCell(tools, {...question, ...luaDefinition});
  }
  return answerCodeImporters(tools, question, pythonTypes);
}

async function readLuaExportDefinition(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  pythonTypes: PythonSharedTypes | undefined
): Promise<{readonly cell: string; readonly offset: number} | undefined> {
  const definition = await readFirstDefinition(tools, question, pythonTypes);
  if (definition?.kind !== 'export' || definition.name === undefined) {
    return undefined;
  }
  const owner = question.notebook.cells.find(
    cell => cell.name === definition.cell && CHECKING_LANGUAGES[cell.language].checker === 'lua'
  );
  const position =
    owner === undefined
      ? undefined
      : (await CHECKING_LANGUAGES.lua.readRenameExports(owner.source)).find(
          entry => entry.name === definition.name
        )?.from;
  return owner === undefined || position === undefined ? undefined : {cell: owner.name, offset: position};
}

async function answerCodeImporters(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  pythonTypes: PythonSharedTypes | undefined
): Promise<LanguageAnswer> {
  const compilers = readCompilers(tools);
  const answer = await answerLanguageQuestion(tools, question, pythonTypes);
  const places =
    answer.feature === 'rename' && answer.value.kind === 'refused' && answer.value.unfollowed !== undefined
      ? await answerLanguageQuestion(tools, {...question, feature: 'references'}, pythonTypes)
      : answer;
  const exported = await readExportAt(question, places);
  if (exported === undefined) {
    return answer;
  }
  const importers = await compilers.askPythonImporters(question.notebook, exported.cell, exported.name);
  const readers = listRReaders(question.notebook.cells, exported.cell, exported.name);
  const own = withReaders(question, answer, readers);
  if (question.feature === 'references') {
    const combined = mergeAnswers(question, own, {
      feature: 'references',
      value: {places: importers, firstReads: [], unlisted: []}
    });
    return addLuaImporters(tools, question, exported, combined);
  }
  const changes = importers.map(({cell, source, spans}) => ({
    cell,
    source,
    edits: spans.map(span => ({...span, insert: question.newName}))
  }));
  const combined = mergeAnswers(question, own, {feature: 'rename', value: {kind: 'renamed', changes}});
  return addLuaImporters(tools, question, exported, combined);
}
async function addLuaImporters(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  symbol: {readonly cell: string; readonly name: string},
  answer: LanguageAnswer
): Promise<LanguageAnswer> {
  if (!question.notebook.cells.some(cell => CHECKING_LANGUAGES[cell.language].checker === 'lua')) {
    return answer;
  }
  const {findLuaImporters, renameLuaImporters} = await import('#/luaChecker/luaCrossSymbols.ts');
  const analyzer = await readCompilers(tools).readLuaAnalyzer();
  if (question.feature === 'references') {
    const places = findLuaImporters(analyzer, question.notebook, symbol);
    if (places === undefined) {
      return answer;
    }
    return mergeAnswers(question, answer, {
      feature: 'references',
      value: {places, firstReads: [], unlisted: []}
    });
  }
  return mergeAnswers(question, answer, {
    feature: 'rename',
    value: renameLuaImporters(analyzer, question.notebook, symbol, question.newName)
  });
}

async function askLuaCell(tools: CompileTools, question: LanguageQuestion): Promise<LanguageAnswer> {
  const {askLua} = await import('#/luaChecker/luaLanguage.ts');
  const compilers = readCompilers(tools);
  const analyzer = await compilers.readLuaAnalyzer();
  const answer = askLua(analyzer, question, compilers.readLuaStubs(question.notebook));
  if (
    question.feature !== 'rename' &&
    question.feature !== 'references' &&
    question.feature !== 'definition'
  ) {
    return answer;
  }
  const {resolveLuaSharedSymbol} = await import('#/luaChecker/luaCrossSymbols.ts');
  const luaTypes = compilers.readLuaTypes(question.notebook);
  const candidates = listLuaSymbolCandidates(question.notebook.cells, luaTypes);
  const symbol = resolveLuaSharedSymbol(
    analyzer,
    question.notebook,
    question.cell,
    question.offset,
    candidates
  );
  if (symbol === undefined) {
    return answer;
  }
  return answerLuaOwner(tools, question, symbol, answer);
}

async function answerLuaOwner(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references' | 'definition'}>,
  symbol: {readonly cell: string; readonly name: string},
  answer: LanguageAnswer
): Promise<LanguageAnswer> {
  const owner = question.notebook.cells.find(cell => cell.name === symbol.cell);
  if (owner === undefined) {
    return answer;
  }
  if (question.feature === 'definition') {
    return CHECKING_LANGUAGES[owner.language].checker === 'lua'
      ? answer
      : {
          feature: 'definition',
          value: [{kind: 'export', cell: owner.name, name: symbol.name}]
        };
  }
  if (CHECKING_LANGUAGES[owner.language].checker !== 'lua') {
    const position = await readShareOffset(owner.source, owner.language, {
      kind: 'export',
      cell: owner.name,
      name: symbol.name
    });
    return position === undefined
      ? answer
      : askCell(tools, {...question, cell: owner.name, offset: position}, owner.language);
  }
  return answerLuaSharedSymbol(tools, question, symbol, answer);
}

function listLuaSymbolCandidates(
  cells: LanguageQuestion['notebook']['cells'],
  luaTypes: PythonSharedTypes | undefined
): {readonly cell: string; readonly name: string}[] {
  return cells.flatMap(cell => {
    const checking = CHECKING_LANGUAGES[cell.language];
    const names =
      checking.checker === 'lua'
        ? [...(luaTypes?.get(cell.name)?.keys() ?? [])]
        : (checking.readExports?.(cell.source, undefined)?.names ??
          checking.readRenameExports?.(cell.source).map(entry => entry.name) ??
          []);
    return names.map(name => ({cell: cell.name, name}));
  });
}

async function answerLuaSharedSymbol(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  symbol: {readonly cell: string; readonly name: string},
  answer: LanguageAnswer
): Promise<LanguageAnswer> {
  const compilers = readCompilers(tools);
  const pythonTypes = await compilers.checkPython(question.notebook);
  const other = await answerSharedSymbol(tools, question, symbol, pythonTypes);
  const python = await compilers.askPythonImporters(question.notebook, symbol.cell, symbol.name);
  const readers = listRReaders(question.notebook.cells, symbol.cell, symbol.name);
  const extra: LanguageAnswer =
    question.feature === 'references'
      ? {feature: 'references', value: {places: python, firstReads: [], unlisted: []}}
      : {
          feature: 'rename',
          value: {
            kind: 'renamed',
            changes: python.map(place => ({
              cell: place.cell,
              source: place.source,
              edits: place.spans.map(span => ({...span, insert: question.newName}))
            }))
          }
        };
  return mergeAnswers(question, mergeAnswers(question, answer, withReaders(question, other, readers)), extra);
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
async function readExportAt(
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  answer: LanguageAnswer
): Promise<{readonly cell: string; readonly name: string} | undefined> {
  const places = readAnswerPlaces(answer);
  for (const place of places) {
    const owner = question.notebook.cells.find(cell => cell.name === place.cell);
    if (owner === undefined) {
      continue;
    }
    const exported = (await CHECKING_LANGUAGES[owner.language].readRenameExports?.(owner.source))?.find(
      name => place.spans.some(span => span.from <= name.from && span.to >= name.to)
    );
    if (exported !== undefined) {
      return {cell: owner.name, name: exported.name};
    }
  }
  return undefined;
}

function readAnswerPlaces(answer: LanguageAnswer): readonly {
  readonly cell: string;
  readonly spans: readonly {readonly from: number; readonly to: number}[];
}[] {
  if (answer.feature === 'references') {
    return answer.value.places;
  }
  if (answer.feature === 'rename' && answer.value.kind === 'renamed') {
    return answer.value.changes.map(change => ({cell: change.cell, spans: change.edits}));
  }
  return [];
}

/** The Python cell and the place it writes the name TypeScript reads at the question's place, if any. */
async function readPythonShareAt(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  pythonTypes: PythonSharedTypes | undefined
): Promise<{readonly cell: string; readonly offset: number} | undefined> {
  const target = await readFirstDefinition(tools, question, pythonTypes);
  const owner = question.notebook.cells.find(cell => target?.kind === 'export' && cell.name === target.cell);
  if (
    target?.kind !== 'export' ||
    target.name === undefined ||
    owner === undefined ||
    CHECKING_LANGUAGES[owner.language].checker !== 'python'
  ) {
    return undefined;
  }
  const written = findShareDefinition(owner.source, target.name);
  return written === undefined ? undefined : {cell: owner.name, offset: written.from};
}

/** Where the checker first says the name at the question's place is defined. */
async function readFirstDefinition(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  pythonTypes: PythonSharedTypes | undefined
): Promise<DefinitionTarget | undefined> {
  const definition = await answerLanguageQuestion(
    tools,
    {feature: 'definition', notebook: question.notebook, cell: question.cell, offset: question.offset},
    pythonTypes
  );
  return definition.feature === 'definition' ? definition.value[0] : undefined;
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
