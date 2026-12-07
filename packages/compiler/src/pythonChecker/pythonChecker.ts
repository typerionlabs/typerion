import type {Cell} from '@typerionlabs/format';
import {readNativeNotebookSpecifier, readPythonExports} from '@typerionlabs/format/cells';
import {STANDARD_PYTHON_MODULES} from '@typerionlabs/python/stdlib';

import {askPythonLanguage, askPythonSymbol} from '#/pythonChecker/pythonLanguage.ts';
import {computePythonProject, REVEAL_PATH} from '#/pythonChecker/pythonProject.ts';
import type {PythonProject} from '#/pythonChecker/pythonProject.ts';
import {computeRecoveredPythonProject, describePythonUnavailable} from '#/pythonChecker/pythonRecovery.ts';
import {findPythonImporters} from '#/pythonChecker/pythonSymbols.ts';
import {createTypedDictReader} from '#/pythonChecker/pythonTypedDicts.ts';
import {readOwnedPythonTypes} from '#/pythonChecker/pythonTypeOwners.ts';
import {parsePythonDataType} from '#/pythonChecker/pythonTypes.ts';
import {
  computePythonLines,
  consumePythonRange,
  withPythonWorkspace
} from '#/pythonChecker/pythonWorkspace.ts';
import {readPythonCell} from '#/pythonStackError.ts';
import {CHECKER_CODES} from '#/runProblems.ts';
import {describeComputedPythonShares, describeUnsharedValue} from '#/shareHints.ts';
import type {ProblemFix, SourceProblem} from '#/types/compile.ts';
import type {CellSpan} from '#/types/language.ts';
import type {
  PythonChecker,
  PythonCheckRecovery,
  PythonDefinitions,
  PythonSharedName,
  PythonSharedType,
  PythonSharedTypes,
  TypeScriptStubs
} from '#/types/python.ts';
import init, {Position, Severity} from '#/vendor/ty/ty_wasm.js';
import type {CodeAction, Diagnostic, FileHandle, LocationLink, Workspace} from '#/vendor/ty/ty_wasm.js';

/*
 * Types.
 */

type CheckedProject = {
  readonly project: PythonProject;
  readonly cells: readonly Pick<Cell, 'name' | 'language' | 'source'>[];
  readonly token: string;
  types?: PythonSharedTypes;
  definitions?: PythonDefinitions;
  problems?: readonly SourceProblem[];
};

/*
 * Constants.
 */

const REVEALED_TYPE_PATTERN = /^Revealed type: `(.*)`$/s;
const REVEAL_PREFIX = 'reveal_type(';
const MISSING_CELL_MEMBER = /^Module `cell\.([^`]+)` has no member `([^`]+)`/;

/** ty's message for a name a module doesn't have, naming the module and the name. */
const MISSING_MEMBER = /^Module `([^`]+)` has no member `([^`]+)`/;

/** ty's message for a module it cannot find, naming the module. */
const UNRESOLVED_MODULE = /^Cannot resolve imported module `([^`]+)`/;

/** ty's words for an `await`, `async for` or `async with` outside an `async def`. */
const OUTSIDE_ASYNC = /outside of an asynchronous function/;

/** A line that opens a function's or a class's body, which a cell's own top-level await doesn't reach. */
const SYNC_BODY = /^\s*(?:def|class)\s/;

/** ty's message for `from cell import <name>`, naming the cell's module. */
const MISSING_CELL_SUBMODULE = /^Module `cell` has no member `([^`]+)`/;

/** A name a Python cell imports that its cell doesn't share, which stops a run as it always has. */
const UNSHARED_CODE = 'py-unshared';

/** The most of ty's fixes a problem offers, so a common name's many homes don't bury the message. */
const MAX_CHECKER_FIXES = 3;

/**
 * Fixes that would write the checker or the notebook's internals into the cell: a `ty: ignore` comment,
 * or an import from `_cell`, which holds each cell's code beside the `cell` its importers read.
 */
const HIDDEN_FIX_PATTERN = /ty: ignore|\b_cell\./;

/**
 * ty's titles for its import fixes: `import pathlib.Path` for a name, `import pathlib` for a module, and
 * for qualifying a name, `qualify math.sqrt`.
 */
const IMPORT_TITLE_PATTERN = /^import ([\w.]+)\.(\w+)$/;

const MODULE_IMPORT_TITLE_PATTERN = /^import ([\w.]+)$/;

const QUALIFY_TITLE_PATTERN = /^qualify ([\w.]+)$/;

/** The module that holds what other cells share, `cell.<name>`. */
const CELL_MODULE = 'cell';

/**
 * Modules with stubs here, whose unresolved imports are real: Typerion's own, and each cell's. Any other
 * module outside the standard library runs without types, and the package check answers for it.
 */
const TYPED_MODULES: ReadonlySet<string> = new Set([CELL_MODULE, 'typerion']);

// The SDK owns one global instance. Share its in-flight initialization across concurrent loaders.
let initialization: Promise<unknown> | undefined;

/**
 * Loads only ty and its embedded standard library, from disk bytes or a browser response.
 * @sideEffect Compiles and instantiates WebAssembly.
 */
export async function loadPythonChecker(
  wasm: Uint8Array | Response,
  recovery?: PythonCheckRecovery
): Promise<PythonChecker> {
  if (!(wasm instanceof Uint8Array) && !wasm.ok) {
    throw new Error(`Couldn't load the Python checker: ${wasm.url} answered ${wasm.status}.`);
  }
  initialization ??= init({module_or_path: wasm});
  const pending = initialization;
  try {
    await pending;
  } catch (error) {
    if (initialization === pending) {
      initialization = undefined;
    }
    throw error;
  }
  // Only the latest project with TypeScript's stubs and the latest without, and plain results, survive
  // a query, never native handles. A build checks without stubs, then with them, so a rebuild of the
  // same draft reruns neither. Newest first.
  let cached: readonly CheckedProject[] = [];
  const currentProject = (
    cells: readonly Cell[],
    packageSources?: ReadonlyMap<string, string>,
    notebookSources?: ReadonlyMap<string, string>,
    typeScriptStubs?: TypeScriptStubs
  ): CheckedProject => {
    const project = computeRecoveredPythonProject(
      computePythonProject(cells, packageSources, notebookSources, typeScriptStubs),
      recovery
    );
    const known = cached.find(
      candidate => checkIsSameDraft(candidate.cells, cells) && checkIsSameProject(candidate.project, project)
    );
    if (known !== undefined) {
      return known;
    }
    const current = {
      project,
      cells: cells.map(({name, language, source}) => ({name, language, source})),
      token: crypto.randomUUID()
    };
    cached = [current, ...cached.filter(other => checkHasStubs(other.project) !== checkHasStubs(project))];
    return current;
  };
  return {
    check: async (cells, packageSources, notebookSources, typeScriptStubs) => {
      const current = currentProject(cells, packageSources, notebookSources, typeScriptStubs);
      return readCheckedProject(current).types;
    },
    readDefinitions: async (cells, packageSources, notebookSources, typeScriptStubs) => {
      const current = currentProject(cells, packageSources, notebookSources, typeScriptStubs);
      current.definitions ??= withProject(current.project, readPythonDefinitions);
      return current.definitions;
    },
    readProblems: async (cells, packageSources, notebookSources, typeScriptStubs) => {
      const current = currentProject(cells, packageSources, notebookSources, typeScriptStubs);
      return readCheckedProject(current).problems;
    },
    ask: (question, packageSources, notebookSources, typeScriptStubs) => {
      const current = currentProject(
        question.notebook.cells,
        packageSources,
        notebookSources,
        typeScriptStubs
      );
      return askPythonLanguage(current.project, current.token, question);
    },
    askSymbol: (question, packageSources, notebookSources, typeScriptStubs) => {
      const current = currentProject(
        question.notebook.cells,
        packageSources,
        notebookSources,
        typeScriptStubs
      );
      return askPythonSymbol(current.project, question);
    },
    askImporters: (notebook, owner, name, packageSources, notebookSources, typeScriptStubs) => {
      const current = currentProject(notebook.cells, packageSources, notebookSources, typeScriptStubs);
      return findPythonImporters(current.project, owner, name);
    }
  };
}

/*
 * Helpers.
 */

function checkHasStubs(project: PythonProject): boolean {
  return project.codeNamesByModule.size > 0;
}

function checkIsSameDraft(before: CheckedProject['cells'], after: readonly Cell[]): boolean {
  return (
    before.length === after.length &&
    before.every((cell, index) => {
      const current = after[index];
      return (
        current !== undefined &&
        cell.name === current.name &&
        cell.language === current.language &&
        cell.source === current.source
      );
    })
  );
}

function checkIsSameProject(before: PythonProject, after: PythonProject): boolean {
  return (
    checkIsSameStrings(before.files, after.files) &&
    checkIsSameCodeNames(before.codeNamesByModule, after.codeNamesByModule) &&
    checkIsSameStrings(before.sourcePathByCell, after.sourcePathByCell) &&
    checkIsSameStrings(before.cellNameByModule, after.cellNameByModule) &&
    checkIsSameSharedNames(before.sharedNames, after.sharedNames)
  );
}

function checkIsSameStrings(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>
): boolean {
  if (before.size !== after.size) {
    return false;
  }
  for (const [key, value] of after) {
    if (before.get(key) !== value) {
      return false;
    }
  }
  return true;
}

function checkIsSameCodeNames(
  before: PythonProject['codeNamesByModule'],
  after: PythonProject['codeNamesByModule']
): boolean {
  if (before.size !== after.size) {
    return false;
  }
  for (const [module, names] of after) {
    const previous = before.get(module);
    if (previous?.size !== names.size || [...names].some(name => !previous.has(name))) {
      return false;
    }
  }
  return true;
}

function checkIsSameSharedNames(
  before: PythonProject['sharedNames'],
  after: PythonProject['sharedNames']
): boolean {
  if (before.size !== after.size) {
    return false;
  }
  for (const [line, shared] of after) {
    const previous = before.get(line);
    if (previous?.cellName !== shared.cellName || previous.name !== shared.name) {
      return false;
    }
  }
  return true;
}

/** @sideEffect Creates and frees a native project workspace. */
function withProject<T>(
  project: PythonProject,
  read: (workspace: Workspace, reveal: FileHandle, project: PythonProject) => ReadonlyMap<string, T>
): ReadonlyMap<string, T> {
  if (project.sharedNames.size === 0) {
    return new Map();
  }
  return withPythonWorkspace(project, (workspace, handles) => {
    const reveal = handles.get(REVEAL_PATH);
    return reveal === undefined ? new Map() : read(workspace, reveal, project);
  });
}

/** @sideEffect Populates the current project's plain result cache. */
function readCheckedProject(current: CheckedProject): {
  readonly types: PythonSharedTypes;
  readonly problems: readonly SourceProblem[];
} {
  if (current.types !== undefined && current.problems !== undefined) {
    return {types: current.types, problems: current.problems};
  }
  if (current.project.sourcePathByCell.size === 0) {
    current.types = new Map();
    current.problems = describePythonUnavailable(current.project);
    return {types: current.types, problems: current.problems};
  }
  const checked = readProject(current.project);
  current.types = checked.types;
  current.problems = checked.problems;
  return checked;
}

/** @sideEffect Reads types and diagnostics in one fresh native workspace. */
function readProject(project: PythonProject): {
  readonly types: PythonSharedTypes;
  readonly problems: readonly SourceProblem[];
} {
  return withPythonWorkspace(
    project,
    (workspace, handles) => {
      const problems = [...project.sourcePathByCell].flatMap(([cell, path]) => {
        const handle = handles.get(path);
        const source = project.files.get(path);
        if (handle === undefined || source === undefined) {
          return [];
        }
        return readPythonCell(cell, () => readCellProblems(workspace, handle, project, cell, source));
      });
      const reveal = handles.get(REVEAL_PATH);
      const types =
        project.sharedNames.size === 0 || reveal === undefined
          ? new Map<string, ReadonlyMap<string, string>>()
          : readSharedTypes(workspace, reveal, project);
      const unavailable = describePythonUnavailable(project);
      return {types, problems: unavailable.length === 0 ? problems : [...problems, ...unavailable]};
    },
    'check'
  );
}

/**
 * ty's diagnostics on one cell, each ending in its rule, as `(invalid-assignment)`. An import that runs
 * without types here is left out: a package the runtime provides, which the package check answers for,
 * or a cell with no Python stub. So is a cell's own top-level `await`, since a cell runs as an async
 * body. A name a cell doesn't share says how to share it.
 * @sideEffect Reads native diagnostics and frees their handles.
 */
function readCellProblems(
  workspace: Workspace,
  handle: FileHandle,
  project: PythonProject,
  cell: string,
  source: string
): readonly SourceProblem[] {
  const diagnostics = workspace.checkFile(handle);
  const lines = computePythonLines(source);
  try {
    const magics = readNotebookMagics(workspace, diagnostics, cell, source, lines);
    return [
      ...magics,
      ...diagnostics.flatMap((diagnostic): readonly SourceProblem[] => {
        const message = diagnostic.message();
        const range = diagnostic.toRange(workspace);
        const span = range === undefined ? undefined : consumePythonRange(range, lines);
        if (checkIsMagicDiagnostic(span, magics)) {
          return [];
        }
        if (checkIsLeftOut(message, span, source, project)) {
          return [];
        }
        const severity = computeProblemSeverity(diagnostic.severity());
        const unshared = rewordUnshared(message, project);
        const code: SourceProblem['code'] =
          unshared === undefined ? `${CHECKER_CODES.python.prefix}${diagnostic.id()}` : UNSHARED_CODE;
        const problem = {cell, span, severity, code, message: `${unshared ?? message} (${diagnostic.id()})`};
        const fixes =
          unshared === undefined
            ? readCheckerFixes(workspace.codeActions(handle, diagnostic) ?? [], lines)
            : readShareFixes(message, project);
        return [fixes.length === 0 ? problem : {...problem, fixes}];
      })
    ];
  } finally {
    for (const diagnostic of diagnostics) {
      diagnostic.free();
    }
  }
}

/** Syntax errors identify real magics without mistaking strings or a continued modulo for commands.
 * @sideEffect Reads native diagnostic ranges.
 */
function readNotebookMagics(
  workspace: Workspace,
  diagnostics: readonly Diagnostic[],
  cell: string,
  source: string,
  lines: readonly CellSpan[]
): readonly SourceProblem[] {
  const problems = new Map<number, SourceProblem>();
  for (const diagnostic of diagnostics) {
    if (diagnostic.id() !== 'invalid-syntax') {
      continue;
    }
    const range = diagnostic.toRange(workspace);
    const span = range === undefined ? undefined : consumePythonRange(range, lines);
    const index =
      span === undefined ? -1 : lines.findIndex(line => line.from <= span.from && span.from <= line.to);
    const line = lines[index];
    if (line === undefined || !/^[ \t]*[%!]/.test(source.slice(line.from, line.to))) {
      continue;
    }
    problems.set(line.from, {
      cell,
      span: line,
      severity: 'error',
      code: 'py-notebook-magic',
      message:
        'Notebook magics are not Python: remove this line and import packages by name instead of installing them.',
      fixes: [
        {
          kind: 'edit',
          title: 'Remove notebook magic',
          edits: [{from: line.from, to: lines[index + 1]?.from ?? source.length, insert: ''}]
        }
      ]
    });
  }
  return [...problems.values()];
}

function checkIsMagicDiagnostic(span: CellSpan | undefined, magics: readonly SourceProblem[]): boolean {
  if (span === undefined) {
    return false;
  }
  return magics.some(
    problem => problem.span !== undefined && problem.span.from <= span.from && span.from <= problem.span.to
  );
}

/**
 * Whether ty's `message` at `span` is one the cell runs fine with, or one the check says in its own
 * words: an import without types, a cell's own top-level `await`, a name its cell does share, or a
 * TypeScript module's code, which the check refuses where a cell imports it.
 */
function checkIsLeftOut(
  message: string,
  span: CellSpan | undefined,
  source: string,
  project: PythonProject
): boolean {
  if (checkIsUntypedImport(message, project) || checkIsCodeMember(message, project)) {
    return true;
  }
  // The worker supplies `display` in each cell's namespace, as it supplies top-level await.
  if (message === 'Name `display` used when not defined') {
    return true;
  }
  if (OUTSIDE_ASYNC.test(message) && span !== undefined && checkIsCellLevel(source, span.from)) {
    return true;
  }
  return readMissingMember(message, project)?.isShared === true;
}

/** ty's words for a name a Python cell doesn't share, said as the notebook's rule. */
/** Sharing the name a cell keeps to itself, from that cell. */
function readShareFixes(message: string, project: PythonProject): readonly ProblemFix[] {
  const member = readMissingMember(message, project);
  if (member === undefined || member.isShared || member.hasDynamicExports) {
    return [];
  }
  const {owner, name} = member;
  return [{kind: 'share', title: `Add ${name} to __all__ in ${owner}`, cell: owner, name}];
}

/**
 * ty's own fixes for a diagnostic, preferred first and a few at most, each an edit to the cell. A fix
 * that would write ty's own markers or Typerion's private module into the cell is left out.
 * @sideEffect Frees `actions`.
 */
function readCheckerFixes(actions: readonly CodeAction[], lines: readonly CellSpan[]): readonly ProblemFix[] {
  try {
    return actions
      .filter(action => !action.edits.some(edit => HIDDEN_FIX_PATTERN.test(edit.new_text)))
      .toSorted((left, right) => Number(right.preferred) - Number(left.preferred))
      .flatMap((action): readonly ProblemFix[] => {
        const edits = action.edits.map(edit => {
          const span = consumePythonRange(edit.range, lines);
          return span === undefined ? undefined : {...span, insert: edit.new_text};
        });
        const placed = edits.filter(edit => edit !== undefined);
        const title = rewordFixTitle(action.title);
        return title !== undefined && placed.length === edits.length && placed.length > 0
          ? [{kind: 'edit', title, edits: placed}]
          : [];
      })
      .slice(0, MAX_CHECKER_FIXES);
  } finally {
    for (const action of actions) {
      action.free();
    }
  }
}

/**
 * ty's fix title in the editor's words, `Import Path from pathlib`, `Import pathlib` or `Write math.sqrt`,
 * or none for a kind of fix the editor doesn't offer.
 */
function rewordFixTitle(title: string): string | undefined {
  const [, module, name] = IMPORT_TITLE_PATTERN.exec(title) ?? [];
  if (module !== undefined && name !== undefined) {
    return `Import ${name} from ${module}`;
  }
  const wholeModule = MODULE_IMPORT_TITLE_PATTERN.exec(title)?.[1];
  if (wholeModule !== undefined) {
    return `Import ${wholeModule}`;
  }
  const qualified = QUALIFY_TITLE_PATTERN.exec(title)?.[1];
  return qualified === undefined ? undefined : `Write ${qualified}`;
}

function rewordUnshared(message: string, project: PythonProject): string | undefined {
  const member = readMissingMember(message, project);
  if (member === undefined || member.isShared) {
    return undefined;
  }
  if (member.hasDynamicExports) {
    return describeComputedPythonShares(member.owner);
  }
  return describeUnsharedValue(member.owner, member.name, 'py');
}

/** Whether ty's `message` is about a name a TypeScript module's stub leaves out as code. */
function checkIsCodeMember(message: string, project: PythonProject): boolean {
  const [, module, name] = MISSING_MEMBER.exec(message) ?? [];
  return (
    module !== undefined && name !== undefined && project.codeNamesByModule.get(module)?.has(name) === true
  );
}

/**
 * Whether ty's `message` is an unresolved import that runs anyway: a module outside the standard library
 * and Typerion's own, or a cell with no Python stub. A relative import, a missing cell and a missing
 * standard or Typerion module stay.
 */
function checkIsUntypedImport(message: string, project: PythonProject): boolean {
  const cellModule = MISSING_CELL_SUBMODULE.exec(message)?.[1];
  if (cellModule !== undefined) {
    return project.untypedCellModules.has(cellModule);
  }
  const module = UNRESOLVED_MODULE.exec(message)?.[1];
  return module !== undefined && checkIsUntypedModule(module, project);
}

/**
 * Whether an unresolved `module` runs anyway. A notebook import is resolved, or refused in Typerion's
 * own words, before the checker reads it.
 */
function checkIsUntypedModule(module: string, project: PythonProject): boolean {
  if (readNativeNotebookSpecifier(module) !== undefined) {
    return true;
  }
  const [top = module, cellName] = module.split('.');
  if (top === CELL_MODULE) {
    return cellName !== undefined && project.untypedCellModules.has(cellName);
  }
  return top !== '' && !TYPED_MODULES.has(top) && !STANDARD_PYTHON_MODULES.has(top);
}

/**
 * The cell and name a "has no member" message is about, when the cell is a Python cell, and whether
 * that cell does share it after all.
 */
function readMissingMember(
  message: string,
  project: PythonProject
):
  | {
      readonly owner: string;
      readonly name: string;
      readonly isShared: boolean;
      readonly hasDynamicExports: boolean;
    }
  | undefined {
  const [, module, name] = MISSING_CELL_MEMBER.exec(message) ?? [];
  const owner = module === undefined ? undefined : project.cellNameByModule.get(module);
  if (owner === undefined || name === undefined) {
    return undefined;
  }
  const isShared = [...project.sharedNames.values()].some(
    shared => shared.cellName === owner && shared.name === name
  );
  const path = project.sourcePathByCell.get(owner);
  const source = path === undefined ? '' : (project.files.get(path) ?? '');
  return {owner, name, isShared, hasDynamicExports: readPythonExports(source).isDynamic};
}

/**
 * Whether `offset` sits in the cell's own body, outside any `def` or `class`, read from the lines that
 * open each block around it by their indentation.
 */
function checkIsCellLevel(source: string, offset: number): boolean {
  const lines = source.slice(0, offset).split('\n');
  const above = lines
    .slice(0, -1)
    .toReversed()
    .filter(line => line.trim() !== '' && !line.trimStart().startsWith('#'));
  const enclosing = above.reduce<{readonly indent: number; readonly openers: readonly string[]}>(
    (found, line) => {
      const indent = computeIndent(line);
      return indent < found.indent ? {indent, openers: [...found.openers, line]} : found;
    },
    {indent: computeIndent(lines.at(-1) ?? ''), openers: []}
  );
  return !enclosing.openers.some(line => SYNC_BODY.test(line));
}

function computeIndent(line: string): number {
  return line.length - line.trimStart().length;
}

function computeProblemSeverity(severity: Severity): SourceProblem['severity'] {
  if (severity === Severity.Warning) {
    return 'warning';
  }
  if (severity === Severity.Info || severity === Severity.Hint) {
    return 'info';
  }
  return 'error';
}

/** @sideEffect Checks native files and frees the resulting diagnostics. */
function readSharedTypes(
  workspace: Workspace,
  reveal: FileHandle,
  project: PythonProject
): PythonSharedTypes {
  const diagnostics = workspace.checkFile(reveal);
  try {
    const revealedByLine = readRevealedTypes(workspace, diagnostics);
    const readIn = createTypedDictReader(project.typedDicts, revealedByLine);
    const shared = [...project.sharedNames].flatMap(([line, name]): readonly PythonSharedType[] => {
      const revealed = revealedByLine.get(line);
      const sourcePath = name.typeSourcePath;
      if (revealed === undefined || sourcePath === undefined) {
        return [];
      }
      const type = parsePythonDataType(revealed, readIn(sourcePath));
      return type === undefined ? [] : [{...name, type}];
    });
    return readOwnedPythonTypes(workspace, project, shared);
  } finally {
    for (const diagnostic of diagnostics) {
      diagnostic.free();
    }
  }
}

/**
 * ty's revealed type spellings, by their line in the reveal module.
 * @sideEffect Queries native diagnostic locations.
 */
function readRevealedTypes(
  workspace: Workspace,
  diagnostics: readonly Diagnostic[]
): ReadonlyMap<number, string> {
  const revealedByLine = new Map<number, string>();
  for (const diagnostic of diagnostics) {
    if (diagnostic.id() !== 'revealed-type') {
      continue;
    }
    const revealed = REVEALED_TYPE_PATTERN.exec(diagnostic.message())?.[1];
    if (revealed === undefined) {
      continue;
    }
    const line = readDiagnosticLine(diagnostic, workspace);
    if (line !== undefined) {
      revealedByLine.set(line, revealed);
    }
  }
  return revealedByLine;
}

/** @sideEffect Allocates and frees native source-range handles. */
function readDiagnosticLine(diagnostic: Diagnostic, workspace: Workspace): number | undefined {
  const range = diagnostic.toRange(workspace);
  if (range === undefined) {
    return undefined;
  }
  try {
    const start = range.start;
    try {
      return start.line;
    } finally {
      start.free();
    }
  } finally {
    range.free();
  }
}

/** @sideEffect Queries native definitions and frees their location and range handles. */
function readPythonDefinitions(
  workspace: Workspace,
  reveal: FileHandle,
  project: PythonProject
): PythonDefinitions {
  const definitions = new Map<string, Map<string, CellSpan>>();
  const linesByPath = new Map<string, readonly CellSpan[]>();
  for (const [line, shared] of project.sharedNames) {
    const span = readPythonDefinition(workspace, reveal, project, line, shared, linesByPath);
    if (span === undefined) {
      continue;
    }
    const byName = definitions.get(shared.cellName) ?? new Map<string, CellSpan>();
    byName.set(shared.name, span);
    definitions.set(shared.cellName, byName);
  }
  return definitions;
}

/** @sideEffect Queries one native target and frees every returned location. */
function readPythonDefinition(
  workspace: Workspace,
  reveal: FileHandle,
  project: PythonProject,
  line: number,
  shared: PythonSharedName,
  linesByPath: Map<string, readonly CellSpan[]>
): CellSpan | undefined {
  const path = project.sourcePathByCell.get(shared.cellName);
  const source = path === undefined ? undefined : project.files.get(path);
  if (path === undefined || source === undefined) {
    return undefined;
  }
  const column = REVEAL_PREFIX.length + shared.expression.length - shared.name.length + 1;
  // The native query consumes its `Position`. Returned locations remain caller-owned.
  const locations = readPythonCell(shared.cellName, () =>
    workspace.gotoDefinition(reveal, new Position(line, column))
  );
  try {
    const location = locations[0];
    if (locations.length !== 1 || location === undefined || location.path !== path) {
      return undefined;
    }
    const lines = linesByPath.get(path) ?? computePythonLines(source);
    linesByPath.set(path, lines);
    return readIdentifierSpan(location, source, lines, shared.name);
  } finally {
    for (const location of locations) {
      location.free();
    }
  }
}

/** @sideEffect Reads and frees the native identifier selection and its positions. */
function readIdentifierSpan(
  location: LocationLink,
  source: string,
  lines: readonly CellSpan[],
  name: string
): CellSpan | undefined {
  const range = location.selection_range;
  if (range === undefined) {
    return undefined;
  }
  try {
    const start = range.start;
    try {
      const end = range.end;
      try {
        if (start.line !== end.line) {
          return undefined;
        }
        const line = lines[start.line - 1];
        if (line === undefined || start.column < 1 || end.column <= start.column) {
          return undefined;
        }
        const from = line.from + start.column - 1;
        const to = line.from + end.column - 1;
        if (to > line.to || source.slice(from, to) !== name) {
          return undefined;
        }
        return {from, to};
      } finally {
        end.free();
      }
    } finally {
      start.free();
    }
  } finally {
    range.free();
  }
}
