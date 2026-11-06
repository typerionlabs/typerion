import type {Notebook} from '@typerionlabs/format';
import {listTypeScriptImports} from '@typerionlabs/format/cells';
import type {TypeScriptImport} from '@typerionlabs/format/cells';

import {readCompilers} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import {checkIsNodeSpecifier, computeNotebookProgram} from '#/notebookProgram.ts';
import type {NotebookProgram, ProgramDependency} from '#/notebookProgram.ts';
import type {
  BuildResult,
  CellRange,
  CompileProblem,
  DependencyResolver,
  ProblemSeverity,
  TypeScriptDiagnostic
} from '#/types/compile.ts';

/*
 * Types.
 */

type NodeImport = {readonly cell: string; readonly source: string; readonly entry: TypeScriptImport};

/*
 * Constants.
 */

const SEVERITY_BY_CATEGORY: Readonly<Record<TypeScriptDiagnostic['category'], ProblemSeverity>> = {
  0: 'warning',
  1: 'error',
  2: 'info',
  3: 'info'
};

/** TypeScript's "Cannot find module", which a node the resolver failed to load would repeat. */
const MISSING_MODULE_CODE = 2307;

const MESSAGE_CHAIN_INDENT = '  ';

/**
 * Builds a notebook's TypeScript cells: every problem, in the cell it's in, and the JavaScript when none
 * is an error. The `typerion:` nodes the cells import come from `resolve`, and nothing else is fetched.
 * @sideEffect Async: runs the compiler, and asks `resolve` for each node the cells import.
 */
export async function buildNotebook(
  tools: CompileTools,
  notebook: Notebook,
  resolve: DependencyResolver
): Promise<BuildResult> {
  const imports = listNodeImports(notebook);
  const specifiers = [...new Set(imports.map(({entry}) => entry.specifier))];
  const resolutions = await Promise.all(
    specifiers.map(async specifier => ({specifier, resolution: await resolve(specifier)}))
  );
  const dependencies = resolutions.flatMap(({specifier, resolution}): readonly ProgramDependency[] =>
    resolution.kind === 'found' ? [{specifier, source: resolution.source}] : []
  );
  const failures = new Map(
    resolutions.flatMap(({specifier, resolution}) =>
      resolution.kind === 'failed' ? [[specifier, resolution.reason] as const] : []
    )
  );
  const layout = computeNotebookProgram(notebook.cells, dependencies);
  const {diagnostics, emitted} = await readCompilers(tools).checkTypeScript(layout.files);
  const problems = orderProblems(notebook, [
    ...placeDiagnostics(
      diagnostics.filter(diagnostic => !checkRepeatsFailure(diagnostic, failures)),
      layout
    ),
    ...layout.problems,
    ...describeFailures(imports, failures)
  ]);
  if (problems.some(problem => problem.severity === 'error')) {
    return {problems, built: undefined};
  }
  const javascriptByCell = new Map(
    layout.cells.map(cell => {
      const javascript = emitted.get(cell.emittedPath);
      if (javascript === undefined) {
        throw new Error(`The compiler emitted no JavaScript for the cell ${cell.name}.`);
      }
      return [cell.name, javascript] as const;
    })
  );
  return {problems, built: {javascriptByCell}};
}

/*
 * Helpers.
 */

/**
 * Each `typerion:` node import in a TypeScript cell. A cell the module lexer can't read, such as one with
 * JSX, gives none, and TypeScript reports each of its node imports as a module it can't find.
 */
function listNodeImports(notebook: Notebook): readonly NodeImport[] {
  return notebook.cells.flatMap(cell => {
    if (cell.language !== 'ts') {
      return [];
    }
    return (listTypeScriptImports(cell.source) ?? [])
      .filter(entry => checkIsNodeSpecifier(entry.specifier))
      .map(entry => ({cell: cell.name, source: cell.source, entry}));
  });
}

function checkRepeatsFailure(
  diagnostic: TypeScriptDiagnostic,
  failures: ReadonlyMap<string, string>
): boolean {
  const specifier = /'([^']+)'/.exec(diagnostic.text)?.[1];
  return diagnostic.code === MISSING_MODULE_CODE && specifier !== undefined && failures.has(specifier);
}

function describeFailures(
  imports: readonly NodeImport[],
  failures: ReadonlyMap<string, string>
): readonly CompileProblem[] {
  return imports.flatMap(({cell, source, entry}): readonly CompileProblem[] => {
    const reason = failures.get(entry.specifier);
    if (reason === undefined) {
      return [];
    }
    const range = computeRange(source, entry.from, entry.to);
    const message = `Couldn't load ${entry.specifier}: ${reason}`;
    return [{kind: 'cell', cell, range, severity: 'error', code: 'dependency-failed', message}];
  });
}

/**
 * A diagnostic in a Python or R cell's module is about a type its last run gave a name, so it's that
 * cell's, once per name. One inside an imported node is the node's, and named as such.
 */
function placeDiagnostics(
  diagnostics: readonly TypeScriptDiagnostic[],
  layout: NotebookProgram
): readonly CompileProblem[] {
  const placedPaths = new Set([
    ...layout.cells.map(cell => cell.path),
    ...layout.sharedModules.map(module => module.path)
  ]);
  const cellProblems = layout.cells.flatMap(cell =>
    diagnostics
      .filter(diagnostic => diagnostic.fileName === cell.path)
      .map((diagnostic): CompileProblem => {
        const range = computeRange(cell.source, diagnostic.pos, diagnostic.end);
        return {kind: 'cell', cell: cell.name, range, ...describeDiagnostic(diagnostic)};
      })
  );
  const sharedProblems = layout.sharedModules.flatMap(module => {
    const names = new Set(
      diagnostics
        .filter(diagnostic => diagnostic.fileName === module.path)
        .flatMap(diagnostic => module.names[computeLineIndex(module.text, diagnostic.pos)] ?? [])
    );
    return [...names].map((name): CompileProblem => {
      const type = module.typeByName.get(name) ?? 'unknown';
      const message = `The type of \`${name}\` from this cell's last run, \`${type}\`, isn't one TypeScript reads, so TypeScript cells can't import it.`;
      return {
        kind: 'cell',
        cell: module.cell,
        range: undefined,
        severity: 'error',
        code: 'invalid-shared-type',
        message
      };
    });
  });
  const notebookProblems = diagnostics
    .filter(diagnostic => diagnostic.fileName === undefined || !placedPaths.has(diagnostic.fileName))
    .map((diagnostic): CompileProblem => {
      const message = describeNotebookDiagnostic(diagnostic, layout.specifierByPath);
      return {kind: 'notebook', ...describeDiagnostic(diagnostic), message};
    });
  return [...cellProblems, ...sharedProblems, ...notebookProblems];
}

function describeNotebookDiagnostic(
  diagnostic: TypeScriptDiagnostic,
  specifierByPath: ReadonlyMap<string, string>
): string {
  const message = computeMessage(diagnostic);
  const specifier = diagnostic.fileName === undefined ? undefined : specifierByPath.get(diagnostic.fileName);
  if (specifier === undefined) {
    return message;
  }
  return `${specifier} has a problem: ${message}`;
}

function describeDiagnostic(
  diagnostic: TypeScriptDiagnostic
): Pick<CompileProblem, 'severity' | 'code' | 'message'> {
  return {
    severity: SEVERITY_BY_CATEGORY[diagnostic.category],
    code: `ts${diagnostic.code}`,
    message: computeMessage(diagnostic)
  };
}

function orderProblems(notebook: Notebook, problems: readonly CompileProblem[]): readonly CompileProblem[] {
  const cellIndex = new Map(notebook.cells.map((cell, index) => [cell.name, index]));
  return problems.toSorted((left, right) => {
    const byCell = computeCellOrder(left, cellIndex) - computeCellOrder(right, cellIndex);
    if (byCell !== 0) {
      return byCell;
    }
    const leftRange = readRange(left);
    const rightRange = readRange(right);
    if (leftRange === undefined || rightRange === undefined) {
      return Number(leftRange !== undefined) - Number(rightRange !== undefined);
    }
    if (leftRange.line !== rightRange.line) {
      return leftRange.line - rightRange.line;
    }
    return leftRange.column - rightRange.column;
  });
}

function computeCellOrder(problem: CompileProblem, cellIndex: ReadonlyMap<string, number>): number {
  return problem.kind === 'cell' ? (cellIndex.get(problem.cell) ?? 0) : cellIndex.size;
}

function readRange(problem: CompileProblem): CellRange | undefined {
  return problem.kind === 'cell' ? problem.range : undefined;
}

/** A diagnostic with no span has a negative offset, which maps to the start. */
function computeRange(source: string, from: number, to: number): CellRange {
  const start = computePosition(source, Math.max(from, 0));
  const end = computePosition(source, Math.max(to, from, 0));
  return {line: start.line, column: start.column, endLine: end.line, endColumn: end.column};
}

function computePosition(source: string, offset: number): {readonly line: number; readonly column: number} {
  const before = source.slice(0, offset);
  const lineStart = before.lastIndexOf('\n') + 1;
  return {line: computeLineIndex(source, offset) + 1, column: offset - lineStart + 1};
}

function computeLineIndex(text: string, offset: number): number {
  return text.slice(0, Math.max(offset, 0)).split('\n').length - 1;
}

function computeMessage(diagnostic: TypeScriptDiagnostic, depth = 0): string {
  const line = `${MESSAGE_CHAIN_INDENT.repeat(depth)}${diagnostic.text}`;
  const chain = (diagnostic.messageChain ?? []).map(link => computeMessage(link, depth + 1));
  return [line, ...chain].join('\n');
}
