import {listTypeScriptImports} from '@typerionlabs/format/cells';
import {isCompiledCell, isTextCell} from '@typerionlabs/format/languages';

import {readCompilers} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import {computeCellCompletions, computeResolvedCompletion} from '#/completion.ts';
import {computeDefinitionTarget} from '#/definition.ts';
import {computeCellHover} from '#/hover.ts';
import {
  checkIsNotebookSourcePath,
  checkIsCellSourcePath,
  computeNotebookProgram,
  computeNotebookQueryProgram,
  PROGRAM_ROOT,
  SHARED_DECLARATION_PREFIX
} from '#/notebookProgram.ts';
import type {NotebookProgram, ProgramCell} from '#/notebookProgram.ts';
import {computeCellReferences} from '#/references.ts';
import {checkRenameName, computeRenameOutcome, describeRenameRefusal} from '#/rename.ts';
import {computeCellSignatureHelp, computeTextSignatureHelp} from '#/signatureHelp.ts';
import {computePosition, readIdentifier, readWordAt} from '#/sourcePositions.ts';
import {mapMarkdownPoint, mapTextSpan} from '#/textCells.ts';
import type {LanguageAnswer, LanguageQuestion} from '#/types/checker.ts';
import type {TypeScriptSession} from '#/types/compile.ts';
import type {
  CellCompletions,
  CellHover,
  CellSignatureHelp,
  DefinitionTarget,
  ReferencesAnswer,
  RenameOutcome,
  LanguageCompletionItem,
  TypeScriptLocation,
  TypeScriptPosition,
  TypeScriptRename,
  TypeScriptTextEdit
} from '#/types/language.ts';
import type {PythonSharedTypes, SharedSymbol} from '#/types/python.ts';

/*
 * Types.
 */

type QuestionContext = {
  readonly tools: CompileTools;
  readonly session: TypeScriptSession;
  readonly files: ReadonlyMap<string, string>;
  readonly canonicalFiles: ReadonlyMap<string, string>;
  readonly program: NotebookProgram;
  readonly cell: ProgramCell;
  readonly path: string;
  readonly typescript: string;
};

type NativeAnchor = {
  readonly path: string;
  readonly position: TypeScriptPosition;
};

type NativeRename = {
  readonly rename: TypeScriptRename;
  readonly anchor: NativeAnchor | undefined;
};

type CellDraft = Pick<LanguageQuestion['notebook']['cells'][number], 'name' | 'language' | 'source'>;

type QueryScope = {
  readonly cells: readonly CellDraft[];
  readonly files: ReadonlyMap<string, string>;
  readonly program: NotebookProgram;
};

/*
 * Constants.
 */

const QUERY_SCOPE_WORD_COUNT = 4;

const QUERY_SCOPE_HEX_WORD_WIDTH = 8;
const SHARED_IMPORT_QUERY_PATH = `${PROGRAM_ROOT}/queries/shared-import.ts`;
const SHARED_IMPORT_PREFIX = 'import {';

/** Only the current draft is retained. Its random filenames retire cloned items without a history cache. */
const QUERY_SCOPES = new WeakMap<CompileTools, QueryScope>();

/**
 * Every file but the cells' stays as the last check left it, so a question never resolves a node or
 * fetches a package.
 * @sideEffect Updates the TypeScript session's open files, and starts a session when none is running.
 */
export async function answerLanguageQuestion(
  tools: CompileTools,
  question: LanguageQuestion,
  pythonTypes: PythonSharedTypes | undefined = readCompilers(tools).readPythonTypes(question.notebook)
): Promise<LanguageAnswer> {
  const authored = readLanguageCell(question);
  const program = await readQuestionProgram(tools, question.notebook, pythonTypes);
  const cell = program.cells.find(candidate => candidate.name === authored.name);
  if (cell === undefined) {
    return answerOutsideExpression(question);
  }
  if (question.feature === 'resolveCompletion') {
    const path = readCompletionPath(question.item, cell);
    if (path === undefined) {
      throw new Error(
        `That completion wasn't one \`${question.cell}\` offered, so it can't be resolved there.`
      );
    }
    return askOnProgram<LanguageAnswer>(tools, program, cell, path, context => ({
      feature: 'resolveCompletion',
      value: computeResolvedCompletion(
        context.session.resolveCompletion(question.item),
        context.typescript,
        cell,
        context.path
      )
    }));
  }
  if (question.feature === 'rename') {
    const refusal = checkRenameName(question.newName);
    if (refusal !== undefined) {
      return {feature: 'rename', value: {kind: 'refused', reason: refusal}};
    }
  }
  const point =
    cell.module.kind === 'text'
      ? mapMarkdownPoint(cell.module.mapping, question.offset)
      : {offset: question.offset, path: cell.path};
  if (point === undefined) {
    return answerOutsideExpression(question);
  }
  return askOnProgram(tools, program, cell, point.path ?? cell.path, context =>
    answerOnSession(context, question, point.offset)
  );
}

/**
 * The checker's answer about a name a query reads from another cell, asked at `offset` in the module
 * Typerion makes of the query, where that module imports the name.
 * @sideEffect Updates the TypeScript session's open files, and starts a session when none is running.
 */
export async function answerSqlImport(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'hover' | 'definition' | 'references'}>,
  pythonTypes: PythonSharedTypes | undefined
): Promise<LanguageAnswer> {
  const program = await readQuestionProgram(tools, question.notebook, pythonTypes);
  const cell = program.cells.find(candidate => candidate.name === question.cell);
  if (cell?.module.kind !== 'sql') {
    throw new Error(`The notebook has no SQL cell named \`${question.cell}\` to ask about.`);
  }
  return askOnProgram(tools, program, cell, cell.path, context =>
    answerOnSession(context, question, question.offset)
  );
}

/**
 * TypeScript's share of a rename or a search that starts in a Python cell, for a name that cell
 * shares: the cells that read it from the module Typerion made of its shares, and any query that does.
 * @sideEffect Updates the TypeScript session's open files, and starts a session when none is running.
 */
export async function answerSharedSymbol(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  shared: SharedSymbol,
  pythonTypes: PythonSharedTypes | undefined
): Promise<LanguageAnswer> {
  const program = await readQuestionProgram(tools, question.notebook, pythonTypes);
  const module = program.sharedModules.find(candidate => candidate.cell === shared.cell);
  if (
    module === undefined &&
    question.notebook.cells.some(cell => cell.name === shared.cell && isCompiledCell(cell))
  ) {
    return askAtImport(tools, question, shared, program);
  }
  const line = module?.names.indexOf(shared.name) ?? -1;
  if (module === undefined || line === -1) {
    return question.feature === 'rename'
      ? {feature: 'rename', value: {kind: 'renamed', changes: []}}
      : {feature: 'references', value: {places: [], firstReads: [], unlisted: []}};
  }
  const position = {line, character: SHARED_DECLARATION_PREFIX.length};
  const canonicalFiles = QUERY_SCOPES.get(tools)?.files ?? program.files;
  return readCompilers(tools).askTypeScript(
    openFiles => computeQuestionFiles(openFiles, program, canonicalFiles, undefined),
    (session): LanguageAnswer => {
      if (question.feature === 'references') {
        const locations = session.references(module.path, position);
        return {feature: 'references', value: computeCellReferences(locations, program, program.files)};
      }
      const rename = session.rename(module.path, position, question.newName);
      if (rename.kind === 'refused') {
        return {feature: 'rename', value: rename};
      }
      // The Python cell's own share is renamed by Python, so only its readers' edits stay.
      const editsByPath = new Map([...rename.editsByPath].filter(([path]) => path !== module.path));
      return {
        feature: 'rename',
        value: computeRenameOutcome({kind: 'renamed', editsByPath}, program, program.files)
      };
    }
  );
}

/*
 * Helpers.
 */

/**
 * An aliased import asks about the public name, including forwarded exports, without renaming its local.
 * @sideEffect Opens a temporary native query document.
 */
function askAtImport(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>,
  shared: SharedSymbol,
  program: NotebookProgram
): LanguageAnswer {
  const source = `${SHARED_IMPORT_PREFIX}${shared.name} as __typerion_import} from ${JSON.stringify(`cell:${shared.cell}`)};`;
  const canonicalFiles = QUERY_SCOPES.get(tools)?.files ?? program.files;
  return readCompilers(tools).askTypeScript(
    openFiles =>
      new Map([
        ...computeQuestionFiles(openFiles, program, canonicalFiles, undefined),
        [SHARED_IMPORT_QUERY_PATH, source]
      ]),
    (session, files): LanguageAnswer => {
      const position = {line: 0, character: SHARED_IMPORT_PREFIX.length};
      if (question.feature === 'references') {
        const locations = session
          .references(SHARED_IMPORT_QUERY_PATH, position)
          .filter(location => location.path !== SHARED_IMPORT_QUERY_PATH);
        return {feature: 'references', value: computeCellReferences(locations, program, files)};
      }
      const rename = session.rename(SHARED_IMPORT_QUERY_PATH, position, question.newName);
      if (rename.kind === 'refused') {
        return {feature: 'rename', value: rename};
      }
      const editsByPath = new Map(
        [...rename.editsByPath].filter(([path]) => path !== SHARED_IMPORT_QUERY_PATH)
      );
      return {feature: 'rename', value: computeRenameOutcome({kind: 'renamed', editsByPath}, program, files)};
    }
  );
}

/** @sideEffect Replaces the compiler's query scope when its draft or canonical modules change. */
async function readQuestionProgram(
  tools: CompileTools,
  notebook: LanguageQuestion['notebook'],
  pythonTypes: PythonSharedTypes | undefined
): Promise<NotebookProgram> {
  const {cells} = notebook;
  const program = await computeNotebookProgram(
    cells,
    [],
    pythonTypes,
    readCompilers(tools).readLuaTypes(notebook)
  );
  if (!cells.some(cell => isTextCell(cell))) {
    QUERY_SCOPES.delete(tools);
    return program;
  }
  const previous = QUERY_SCOPES.get(tools);
  if (
    previous !== undefined &&
    checkSameCellDrafts(previous.cells, cells) &&
    checkSameProgramFiles(previous.files, program.files)
  ) {
    return previous.program;
  }
  const scopeId = createQueryScopeId();
  const query = computeNotebookQueryProgram(program, cells, scopeId);
  QUERY_SCOPES.set(tools, {
    cells: cells.map(({name, language, source}) => ({name, language, source})),
    files: program.files,
    program: query
  });
  return query;
}

function checkSameCellDrafts(previous: readonly CellDraft[], current: readonly CellDraft[]): boolean {
  return (
    previous.length === current.length &&
    current.every((cell, index) => {
      const draft = previous[index];
      return (
        draft !== undefined &&
        draft.name === cell.name &&
        draft.language === cell.language &&
        draft.source === cell.source
      );
    })
  );
}

function checkSameProgramFiles(
  previous: ReadonlyMap<string, string>,
  current: ReadonlyMap<string, string>
): boolean {
  if (previous.size !== current.size) {
    return false;
  }
  for (const [path, source] of current) {
    if (previous.get(path) !== source) {
      return false;
    }
  }
  return true;
}

/** @sideEffect Reads 128 random bits for a private native-document namespace. */
function createQueryScopeId(): string {
  const words = crypto.getRandomValues(new Uint32Array(QUERY_SCOPE_WORD_COUNT));
  let id = '';
  for (const word of words) {
    id += word.toString(16).padStart(QUERY_SCOPE_HEX_WORD_WIDTH, '0');
  }
  return id;
}

/** @sideEffect Updates the native session from this notebook snapshot. */
function askOnProgram<Result>(
  tools: CompileTools,
  program: NotebookProgram,
  cell: ProgramCell,
  path: string,
  answer: (context: QuestionContext) => Result
): Result {
  const canonicalFiles = QUERY_SCOPES.get(tools)?.files ?? program.files;
  return readCompilers(tools).askTypeScript(
    openFiles => computeQuestionFiles(openFiles, program, canonicalFiles, path),
    (session, files) => {
      const typescript = files.get(path);
      if (typescript === undefined) {
        throw new Error(`The language module for \`${cell.name}\` is missing.`);
      }
      return answer({tools, session, files, canonicalFiles, program, cell, path, typescript});
    }
  );
}

/** @sideEffect Closes private documents before querying a canonical native owner. */
function askInCanonicalView<Result>(
  {tools, program, canonicalFiles}: QuestionContext,
  ask: (session: TypeScriptSession) => Result
): Result {
  return readCompilers(tools).askTypeScript(
    openFiles => computeQuestionFiles(openFiles, program, canonicalFiles, undefined),
    session => ask(session)
  );
}

function answerOnSession(
  context: QuestionContext,
  question: Exclude<LanguageQuestion, {readonly feature: 'resolveCompletion'}>,
  offset: number
): LanguageAnswer {
  switch (question.feature) {
    case 'hover':
      return {feature: 'hover', value: answerHover(context, offset)};
    case 'complete':
      return {
        feature: 'complete',
        value: answerCompletion(context, offset, question.triggerCharacter)
      };
    case 'signatureHelp':
      return {
        feature: 'signatureHelp',
        value: answerSignatureHelp(context, offset, question.triggerCharacter)
      };
    case 'definition':
      return {feature: 'definition', value: answerDefinition(context, offset)};
    case 'references':
      return {feature: 'references', value: answerReferences(context, offset)};
    case 'rename':
      return {feature: 'rename', value: renameSymbol(context, offset, question.newName)};
  }
}

function answerHover(
  {session, cell, path, typescript}: QuestionContext,
  offset: number
): CellHover | undefined {
  const native = session.hover(path, computePosition(typescript, offset));
  if (native === undefined) {
    return undefined;
  }
  const hover = computeCellHover(native, typescript, offset);
  if (cell.module.kind !== 'text') {
    return hover;
  }
  const span = mapTextSpan(cell.module.mapping, hover, path);
  return span === undefined ? undefined : {...hover, ...span};
}

function answerCompletion(
  {session, cell, path, typescript}: QuestionContext,
  offset: number,
  triggerCharacter: string | undefined
): CellCompletions | undefined {
  const list = session.complete(path, computePosition(typescript, offset), triggerCharacter);
  return list === undefined ? undefined : computeCellCompletions(list, typescript, offset, cell, path);
}

function answerSignatureHelp(
  {session, cell, path, typescript}: QuestionContext,
  offset: number,
  triggerCharacter: string | undefined
): CellSignatureHelp | undefined {
  const help = session.signatureHelp(path, computePosition(typescript, offset), triggerCharacter);
  if (help === undefined) {
    return undefined;
  }
  return cell.module.kind === 'text'
    ? computeTextSignatureHelp(help, typescript, offset, cell.module.mapping, path)
    : computeCellSignatureHelp(help);
}

function answerDefinition(context: QuestionContext, offset: number): readonly DefinitionTarget[] {
  const {session, files, program, path, typescript} = context;
  const targets = session
    .definition(path, computePosition(typescript, offset))
    .flatMap(location => computeDefinitionTarget(location, program, files) ?? []);
  if (targets.some(target => target.kind !== 'declaration')) {
    return targets;
  }
  const key = computeDataKeyDefinition(context, readWordAt(typescript, offset));
  return key === undefined ? targets : [key];
}

/** A record key has no native declaration, so imported data cells retain its first authored field. */
function computeDataKeyDefinition(
  {cell, program}: QuestionContext,
  word: string | undefined
): DefinitionTarget | undefined {
  if (word === undefined) {
    return undefined;
  }
  const imports = readDefinitionImports(cell);
  if (imports === undefined) {
    return undefined;
  }
  for (const candidate of program.cells) {
    if (candidate.module.kind !== 'data' || !imports.has(`cell:${candidate.name}`)) {
      continue;
    }
    const field = candidate.module.origins.keyFields?.get(word);
    if (field !== undefined) {
      return {kind: 'cell', cell: candidate.name, from: field.from, to: field.to};
    }
  }
  return undefined;
}

function readDefinitionImports(cell: ProgramCell): ReadonlySet<string> | undefined {
  if (cell.module.kind === 'text') {
    return new Set(cell.module.imports);
  }
  const parsed = listTypeScriptImports(cell.source);
  if (parsed === undefined) {
    return undefined;
  }
  const imports = new Set<string>();
  for (const {specifier} of parsed) {
    imports.add(specifier);
  }
  return imports;
}

/** @sideEffect Opens isolated native views to collect all authored references. */
function answerReferences(context: QuestionContext, offset: number): ReferencesAnswer {
  const {session, program, path, typescript, canonicalFiles} = context;
  const position = computePosition(typescript, offset);
  const locations = session.references(path, position);
  const hasOtherQueries = checkHasOtherQueryDocuments(context);
  if (canonicalFiles.has(path) && !hasOtherQueries) {
    return computeCellReferences(locations, program, program.files);
  }
  const anchor = readProbeAnchor(context, position, session.definition(path, position));
  const original = readCanonicalReferences(context, locations, anchor);
  if (anchor === undefined || !hasOtherQueries) {
    return computeCellReferences(original, program, program.files);
  }
  const references = collectQueryReferences(context, original, anchor);
  return computeCellReferences(references, program, program.files);
}

/** @sideEffect Opens each remaining private document against the same real native owner. */
function collectQueryReferences(
  context: QuestionContext,
  original: readonly TypeScriptLocation[],
  anchor: NativeAnchor
): readonly TypeScriptLocation[] {
  const {program, path, canonicalFiles} = context;
  let combined: TypeScriptLocation[] | undefined;
  for (const queryPath of program.files.keys()) {
    if (canonicalFiles.has(queryPath) || queryPath === path) {
      continue;
    }
    const references = askOnProgram(context.tools, program, context.cell, queryPath, query =>
      query.session.references(anchor.path, anchor.position)
    );
    for (const location of references) {
      if (location.path === queryPath) {
        combined ??= [...original];
        combined.push(location);
      }
    }
  }
  return combined ?? original;
}

/** @sideEffect Separates canonical references from the selected private document's own symbol uses. */
function readCanonicalReferences(
  context: QuestionContext,
  locations: readonly TypeScriptLocation[],
  anchor: NativeAnchor | undefined
): readonly TypeScriptLocation[] {
  if (context.canonicalFiles.has(context.path)) {
    return locations;
  }
  if (anchor === undefined) {
    return locations.filter(location => location.path === context.path);
  }
  const canonical = askInCanonicalView(context, session => session.references(anchor.path, anchor.position));
  let combined: TypeScriptLocation[] | undefined;
  for (const location of locations) {
    if (location.path === context.path) {
      combined ??= [...canonical];
      combined.push(location);
    }
  }
  return combined ?? canonical;
}

/** @sideEffect Collects isolated native edits before the shared mapper accepts the whole rename. */
function renameSymbol(context: QuestionContext, offset: number, newName: string): RenameOutcome {
  const native = readNativeRename(context, offset, newName);
  const original = readCanonicalRename(context, native, newName);
  if (original.kind === 'refused') {
    return original;
  }
  const rename =
    native.anchor === undefined || !checkHasOtherQueryDocuments(context)
      ? original
      : collectQueryRenames(context, original, native.anchor, newName);
  return computeRenameOutcome(rename, context.program, context.program.files);
}

/** @sideEffect Reads runtime edits without letting a private-only declaration claim canonical users. */
function readCanonicalRename(
  context: QuestionContext,
  native: NativeRename,
  newName: string
): TypeScriptRename {
  if (native.rename.kind === 'refused' || context.canonicalFiles.has(context.path)) {
    return native.rename;
  }
  const own = native.rename.editsByPath.get(context.path);
  if (native.anchor === undefined) {
    const editsByPath = new Map<string, readonly TypeScriptTextEdit[]>();
    if (own !== undefined) {
      editsByPath.set(context.path, own);
    }
    return {kind: 'renamed', editsByPath};
  }
  const anchor = native.anchor;
  const canonical = askInCanonicalView(context, session =>
    session.rename(anchor.path, anchor.position, newName)
  );
  if (canonical.kind === 'refused' || own === undefined || own.length === 0) {
    return canonical;
  }
  const editsByPath = new Map(canonical.editsByPath);
  editsByPath.set(context.path, own);
  return {kind: 'renamed', editsByPath};
}

/** @sideEffect Opens one private native view at a time while accumulating its edits. */
function collectQueryRenames(
  context: QuestionContext,
  original: Extract<TypeScriptRename, {kind: 'renamed'}>,
  anchor: NativeAnchor,
  newName: string
): TypeScriptRename {
  const {program, path, canonicalFiles} = context;
  let combined: Map<string, readonly TypeScriptTextEdit[]> | undefined;
  for (const queryPath of program.files.keys()) {
    if (canonicalFiles.has(queryPath) || queryPath === path) {
      continue;
    }
    const rename = askOnProgram(context.tools, program, context.cell, queryPath, query =>
      query.session.rename(anchor.path, anchor.position, newName)
    );
    if (rename.kind === 'refused') {
      return rename;
    }
    const edits = rename.editsByPath.get(queryPath);
    if (edits !== undefined && edits.length > 0) {
      combined ??= new Map(original.editsByPath);
      combined.set(queryPath, edits);
    }
  }
  return combined === undefined ? original : {kind: 'renamed', editsByPath: combined};
}

/**
 * Renames at the cursor, which renames a local name, a property or an import's own alias as written.
 * Only a name imported as is, which the cursor's rename would alias in this cell alone, is renamed at
 * its definition, so its export and every import of it follow.
 * @sideEffect Reads native cursor and definition edits without changing the selected symbol's ownership.
 */
function readNativeRename(context: QuestionContext, offset: number, newName: string): NativeRename {
  const {session, files, program, path, typescript} = context;
  const position = computePosition(typescript, offset);
  const atCursor = session.rename(path, position, newName);
  const locations = session.definition(path, position);
  const definitions = locations.flatMap(location => {
    const target = computeDefinitionTarget(location, program, files);
    return target === undefined ? [] : [{location, target}];
  });
  const owner = definitions.find(({target}) => target.kind !== 'declaration');
  if (atCursor.kind === 'refused') {
    return {rename: describeCursorRefusal(atCursor, definitions, program), anchor: undefined};
  }
  const name = readWordAt(typescript, offset);
  const isImportedAsIs =
    name !== undefined &&
    checkAliasesImport(atCursor, name, newName) &&
    owner !== undefined &&
    readIdentifier(files.get(owner.location.path) ?? '', owner.location.range) === name;
  if (!isImportedAsIs) {
    return {rename: atCursor, anchor: readProbeAnchor(context, position, locations)};
  }
  const refusal = describeRenameRefusal(owner.target, program);
  if (refusal !== undefined) {
    return {rename: {kind: 'refused', reason: refusal}, anchor: undefined};
  }
  const atDefinition = session.rename(owner.location.path, owner.location.range.start, newName);
  return {
    rename: atDefinition,
    anchor: {path: owner.location.path, position: owner.location.range.start}
  };
}

function checkHasOtherQueryDocuments({program, canonicalFiles, path}: QuestionContext): boolean {
  const selectedQueryCount = canonicalFiles.has(path) ? 0 : 1;
  return program.files.size - canonicalFiles.size > selectedQueryCount;
}

/**
 * Canonical cursor anchors preserve import aliases. Private cursors can follow only an actual native owner.
 */
function readProbeAnchor(
  {canonicalFiles, path}: QuestionContext,
  position: TypeScriptPosition,
  definitions: readonly TypeScriptLocation[]
): NativeAnchor | undefined {
  if (definitions.length === 0) {
    return undefined;
  }
  if (canonicalFiles.has(path)) {
    return {path, position};
  }
  const owner = definitions.find(
    location => canonicalFiles.has(location.path) || !checkIsNotebookSourcePath(location.path)
  );
  return owner === undefined ? undefined : {path: owner.path, position: owner.range.start};
}

/** A name only declarations define comes from a package or the language, which says more than "nothing". */
function describeCursorRefusal(
  refused: Extract<RenameOutcome, {kind: 'refused'}>,
  definitions: readonly {readonly target: DefinitionTarget}[],
  program: NotebookProgram
): Extract<RenameOutcome, {kind: 'refused'}> {
  const [first] = definitions;
  if (first === undefined || definitions.some(({target}) => target.kind !== 'declaration')) {
    return refused;
  }
  return {kind: 'refused', reason: describeRenameRefusal(first.target, program) ?? ''};
}

/** The language service keeps an import's name by writing `name as newName` in its braces. */
function checkAliasesImport(rename: TypeScriptRename, name: string, newName: string): boolean {
  if (rename.kind === 'refused') {
    return false;
  }
  const alias = `${name} as ${newName}`;
  return [...rename.editsByPath.values()].some(edits => edits.some(edit => edit.newText === alias));
}

/**
 * A completion item names the file and offset it was made for. One from another cell, or not from the
 * language service at all, would crash the session, so it's refused first.
 */
function readCompletionPath(item: LanguageCompletionItem, cell: ProgramCell): string | undefined {
  const {data} = item;
  if (
    typeof data !== 'object' ||
    data === null ||
    !('fileName' in data) ||
    typeof data.fileName !== 'string'
  ) {
    return undefined;
  }
  const path = data.fileName;
  if (cell.module.kind === 'text' && path === cell.path) {
    return undefined;
  }
  return checkIsCellSourcePath(cell, path) ? path : undefined;
}

/** An unfinished `declare global` must never change a different document's language answers. */
function computeQuestionFiles(
  openFiles: ReadonlyMap<string, string>,
  program: NotebookProgram,
  canonicalFiles: ReadonlyMap<string, string>,
  selectedPath: string | undefined
): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  for (const [path, source] of openFiles) {
    if (!checkIsNotebookSourcePath(path)) {
      files.set(path, source);
    }
  }
  for (const [path, source] of canonicalFiles) {
    files.set(path, source);
  }
  if (selectedPath !== undefined && !canonicalFiles.has(selectedPath)) {
    const source = program.files.get(selectedPath);
    if (source !== undefined) {
      files.set(selectedPath, source);
    }
  }
  return files;
}

function readLanguageCell(question: LanguageQuestion) {
  const cell = question.notebook.cells.find(candidate => candidate.name === question.cell);
  if (!isCompiledCell(cell) && !isTextCell(cell)) {
    throw new Error(
      `The notebook has no TypeScript or Markdown cell named \`${question.cell}\` to ask about.`
    );
  }
  return cell;
}

function answerOutsideExpression(question: LanguageQuestion): LanguageAnswer {
  switch (question.feature) {
    case 'hover':
    case 'complete':
    case 'signatureHelp':
      return {feature: question.feature, value: undefined};
    case 'definition':
      return {feature: 'definition', value: []};
    case 'references':
      return {feature: 'references', value: {places: [], firstReads: [], unlisted: []}};
    case 'rename':
      return {
        feature: 'rename',
        value: {kind: 'refused', reason: 'Choose a name inside a live value to rename.'}
      };
    case 'resolveCompletion':
      throw new Error('This Markdown cell has no live value completion to resolve.');
  }
}
