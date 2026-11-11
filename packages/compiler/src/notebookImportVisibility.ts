import {listTypeScriptImports} from '@typerionlabs/format/cells';
import type {TypeScriptImport} from '@typerionlabs/format/cells';

import {readCompilers} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import {computeNotebookImportTarget} from '#/notebookImportBuild.ts';
import type {PreparedNotebookImports} from '#/notebookImportBuild.ts';
import type {NotebookProgram, ProgramCell} from '#/notebookProgram.ts';
import {computePosition} from '#/sourcePositions.ts';
import {checkIsPackageSpecifier} from '#/typeAcquisition.ts';
import type {CompileProblem, SourceProblem, TypeScriptSession} from '#/types/compile.ts';

/**
 * Native resolution owns visibility, including alternate paths into the same captured document.
 * @sideEffect Queries the checked TypeScript session without changing its source snapshot.
 */
export function readResolvedImportProblems(
  tools: CompileTools,
  program: NotebookProgram,
  prepared: PreparedNotebookImports
): {readonly cells: readonly SourceProblem[]; readonly notebooks: readonly CompileProblem[]} {
  const cells: SourceProblem[] = [];
  const notebooks: CompileProblem[] = [];
  if (prepared.nodes.length === 0) {
    return {cells, notebooks};
  }
  const pathBySpecifier = new Map<string, string>();
  for (const [path, specifier] of program.specifierByPath) {
    pathBySpecifier.set(specifier, path);
  }
  const rootPaths = new Set(program.cells.map(cell => cell.path));
  for (const module of program.sharedModules) {
    rootPaths.add(module.path);
  }
  for (const specifier of prepared.imports.keys()) {
    rootPaths.add(readModulePath(pathBySpecifier, specifier));
  }
  readCompilers(tools).askTypeScript(
    files => files,
    session => {
      appendRootVisibility(session, program, rootPaths, cells);
      appendImportedVisibility(session, program, prepared, pathBySpecifier, notebooks);
    }
  );
  return {cells, notebooks};
}

/*
 * Helpers.
 */

/** @sideEffect Queries native module owners and appends root cell problems. */
function appendRootVisibility(
  session: TypeScriptSession,
  program: NotebookProgram,
  paths: ReadonlySet<string>,
  problems: SourceProblem[]
): void {
  for (const cell of program.cells) {
    const source = readModuleSource(program, cell.path);
    for (const entry of readPrivateTargets(session, program, cell.path, source, paths)) {
      problems.push(readCellProblem(cell, entry));
    }
  }
  for (const module of program.sharedModules) {
    for (const entry of readPrivateTargets(session, program, module.path, module.text, paths)) {
      problems.push({
        cell: module.cell,
        span: undefined,
        severity: 'error',
        code: 'notebook-import-private',
        message: `Import the published notebook instead of its internal module: ${entry.specifier}`
      });
    }
  }
}

/** @sideEffect Queries native module owners and appends captured-notebook problems. */
function appendImportedVisibility(
  session: TypeScriptSession,
  program: NotebookProgram,
  prepared: PreparedNotebookImports,
  pathBySpecifier: ReadonlyMap<string, string>,
  problems: CompileProblem[]
): void {
  for (const owner of prepared.nodes) {
    const paths = readOwnerPaths(owner, pathBySpecifier);
    for (const module of owner.modules) {
      const path = readModulePath(pathBySpecifier, module.specifier);
      for (const entry of readPrivateTargets(session, program, path, module.source, paths)) {
        problems.push({
          kind: 'notebook',
          severity: 'error',
          code: 'notebook-import-private',
          message: `${owner.node.specifier}, cell ${module.cell}: Import the published notebook instead of its internal module: ${entry.specifier}`
        });
      }
    }
  }
}

function readOwnerPaths(
  owner: PreparedNotebookImports['nodes'][number],
  pathBySpecifier: ReadonlyMap<string, string>
): ReadonlySet<string> {
  const paths = new Set<string>();
  for (const module of owner.modules) {
    paths.add(readModulePath(pathBySpecifier, module.specifier));
  }
  if (owner.react !== undefined) {
    paths.add(readModulePath(pathBySpecifier, owner.react.specifier));
  }
  for (const dependency of owner.node.imports.values()) {
    paths.add(readModulePath(pathBySpecifier, computeNotebookImportTarget(dependency)));
  }
  return paths;
}

function readPrivateTargets(
  session: TypeScriptSession,
  program: NotebookProgram,
  path: string,
  source: string,
  allowed: ReadonlySet<string>
): readonly TypeScriptImport[] {
  const problems: TypeScriptImport[] = [];
  for (const entry of listTypeScriptImports(source) ?? []) {
    if (checkIsPackageSpecifier(entry.specifier)) {
      continue;
    }
    const targets = session.definition(path, computePosition(source, entry.from + 1));
    if (targets.some(target => program.files.has(target.path) && !allowed.has(target.path))) {
      problems.push(entry);
    }
  }
  return problems;
}

function readCellProblem(cell: ProgramCell, entry: TypeScriptImport): SourceProblem {
  let span: SourceProblem['span'];
  if (cell.module.kind === 'source') {
    span = {from: entry.from, to: entry.to};
  } else if (cell.module.kind === 'text') {
    span = {from: cell.module.mapOffset(entry.from), to: cell.module.mapOffset(entry.to)};
  }
  return {
    cell: cell.name,
    span,
    severity: 'error',
    code: 'notebook-import-private',
    message: `Import the published notebook instead of its internal module: ${entry.specifier}`
  };
}

function readModulePath(paths: ReadonlyMap<string, string>, specifier: string): string {
  const path = paths.get(specifier);
  if (path === undefined) {
    throw new Error(`The checked graph has no module path for ${specifier}.`);
  }
  return path;
}

function readModuleSource(program: NotebookProgram, path: string): string {
  const source = program.files.get(path);
  if (source === undefined) {
    throw new Error(`The checked graph has no source for ${path}.`);
  }
  return source;
}
