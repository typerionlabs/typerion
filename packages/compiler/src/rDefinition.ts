/*
 * Where an R cell's name is defined, read from the notebook's sources alone, since no checker follows R:
 * a name another notebook shares, a name another cell shares, or the cell's own top-level assignment.
 */

import type {Notebook} from '@typerionlabs/format';
import {blankRStringsAndComments, readNativeNotebookSpecifier, readRNameAt} from '@typerionlabs/format/cells';
import {escapeRegExp} from '@typerionlabs/format/reg-exp';

import type {DefinitionTarget} from '#/types/language.ts';

/*
 * Constants.
 */

/** `cell.<module>::name`, a read of a name another cell shares, with the module and the name. */
const CELL_READ_PATTERN = /^cell\.([a-z][a-z0-9_]*):::?(.+)$/;

/** `typerion.<path>::name`, a read of a name another notebook shares, with the path and the name. */
const NODE_READ_PATTERN = /^(typerion(?:\.[a-z][a-z0-9_]*){2,3}):::?(.+)$/;

/*
 * Helpers.
 */

/**
 * Where the name at `offset` in R cell `cellName` is defined: the notebook or cell it's read from, or
 * the cell's first top-level `name <-` or `name =`. None for a name made otherwise, such as by
 * `assign()`, or one a package defines.
 */
export function answerRDefinition(
  notebook: Notebook,
  cellName: string,
  offset: number
): readonly DefinitionTarget[] {
  const source = notebook.cells.find(cell => cell.name === cellName)?.source ?? '';
  const name = readRNameAt(source, offset, 'name')?.name;
  if (name === undefined) {
    return [];
  }
  const [, path, nodeName] = NODE_READ_PATTERN.exec(name) ?? [];
  if (path !== undefined && nodeName !== undefined) {
    const specifier = readNativeNotebookSpecifier(path);
    return specifier === undefined ? [] : [{kind: 'node', specifier, name: nodeName}];
  }
  const [, module, member] = CELL_READ_PATTERN.exec(name) ?? [];
  if (module !== undefined && member !== undefined) {
    const owner = notebook.cells.find(cell => cell.name === module.replaceAll('_', '-'));
    return owner === undefined ? [] : [{kind: 'export', cell: owner.name, name: member}];
  }
  const definition = findRDefinition(blankRStringsAndComments(source), name);
  return definition === undefined ? [] : [{kind: 'cell', cell: cellName, ...definition}];
}

/** Where `code` first assigns `name` at the top level, `name <-`, `name <<-` or `name =`, not `==`. */
function findRDefinition(
  code: string,
  name: string
): {readonly from: number; readonly to: number} | undefined {
  const match = new RegExp(`^${escapeRegExp(name)}\\s*(?:<<?-|=(?!=))`, 'm').exec(code);
  return match === null ? undefined : {from: match.index, to: match.index + name.length};
}
