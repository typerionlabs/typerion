import {readDependencySpecifier} from '#/notebookProgram.ts';
import type {NotebookProgram} from '#/notebookProgram.ts';
import {computeOffset, computeSpan, readIdentifier} from '#/sourcePositions.ts';
import type {DefinitionTarget, TypeScriptLocation} from '#/types/language.ts';

export function computeDefinitionTarget(
  location: TypeScriptLocation,
  program: NotebookProgram,
  files: ReadonlyMap<string, string>
): DefinitionTarget {
  const {path, range} = location;
  const text = files.get(path) ?? '';
  const cell = program.cells.find(candidate => candidate.path === path);
  if (cell?.module.kind === 'source') {
    return {kind: 'cell', cell: cell.name, ...computeSpan(cell.source, range)};
  }
  if (cell?.module.kind === 'text') {
    const {mapOffset} = cell.module;
    const from = mapOffset(computeOffset(text, range.start));
    return {
      kind: 'cell',
      cell: cell.name,
      from,
      to: Math.max(from, mapOffset(computeOffset(text, range.end)))
    };
  }
  if (cell !== undefined) {
    return {kind: 'export', cell: cell.name, name: readIdentifier(text, range)};
  }
  const shared = program.sharedModules.find(module => module.path === path);
  if (shared !== undefined) {
    return {kind: 'export', cell: shared.cell, name: readIdentifier(shared.text, range)};
  }
  const specifier = readDependencySpecifier(path);
  if (specifier !== undefined) {
    return {kind: 'node', specifier, name: readIdentifier(text, range)};
  }
  return {kind: 'declaration', path};
}
