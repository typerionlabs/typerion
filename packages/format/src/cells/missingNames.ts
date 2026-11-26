import type {SyntaxNode} from '@lezer/common';
import {parser as javascriptParser} from '@lezer/javascript';
import {parser as pythonParser} from '@lezer/python';

import {blankRStringsAndComments} from '#/cells/cellImports.ts';
import {listPythonExports} from '#/cells/pythonCells.ts';
import {listRExports} from '#/cells/rCells.ts';
import {listTypeScriptExportPositions} from '#/cells/typeScriptCells.ts';
import {escapeRegExp} from '#/regExp.ts';
import type {Cell, CellLanguage} from '#/types/notebook.ts';

/*
 * Helpers.
 */

/** A missing name's remedy, only when another cell provides evidence for it. */
export function findMissingNameImport(
  cells: readonly Pick<Cell, 'name' | 'language' | 'source'>[],
  cellName: string,
  name: string
):
  | {
      readonly line: string;
      readonly move?: string;
      readonly share?: {readonly cell: string; readonly name: string; readonly instruction: string};
    }
  | undefined {
  const index = cells.findIndex(cell => cell.name === cellName);
  const cell = cells[index];
  if (cell === undefined) {
    return undefined;
  }
  const above = cells.slice(0, index).toReversed();
  const others = [...above, ...cells.slice(index + 1)];
  const packageImport = others
    .filter(owner => owner.language === cell.language)
    .map(owner => readPackageImport(owner, name))
    .find(line => line !== undefined);
  if (packageImport !== undefined) {
    return {line: packageImport};
  }
  const owner =
    others.find(candidate => listExports(candidate).includes(name)) ??
    others.find(candidate => checkDefinesName(candidate, name));
  if (owner === undefined) {
    return undefined;
  }
  const line = writeCellImport(cell.language, owner.name, name);
  if (line === undefined) {
    return undefined;
  }
  const move = above.includes(owner) ? {} : {move: owner.name};
  if (listExports(owner).includes(name)) {
    return {line, ...move};
  }
  return {line, ...move, share: {cell: owner.name, name, instruction: describeShare(owner, name)}};
}

/** The same explanation accompanies a check and an uncaught missing-name error. */
export function describeMissingNameImport(imported: {
  readonly line: string;
  readonly move?: string;
  readonly share?: {readonly instruction: string};
}): string {
  const instructions = [
    ...(imported.move === undefined ? [] : [`move cell \`${imported.move}\` above this cell`]),
    ...(imported.share === undefined ? [] : [imported.share.instruction]),
    `add \`${imported.line}\` in this cell`
  ];
  return `Each cell imports what it uses, so ${instructions.join(' and then ')}.`;
}

/** Recognizes only undefined-name errors, not arbitrary quoted words in an exception. */
export function readMissingName(message: string): string | undefined {
  return /(?:NameError: name ['"]([^'"]+)['"] is not defined|ReferenceError: (?:Can't find variable: )?([\w$]+)(?: is not defined)?|object ['"]([^'"]+)['"] not found|could not find function "([^"]+)"|Cannot find name '([^']+)'|Name `([^`]+)` (?:is not defined|used when not defined|is not resolved)|Unresolved reference `([^`]+)`)/
    .exec(message)
    ?.slice(1)
    .find(name => name !== undefined);
}

function listExports(cell: Pick<Cell, 'language' | 'source'>): readonly string[] {
  if (cell.language === 'py') {
    return listPythonExports(cell.source);
  }
  if (cell.language === 'r') {
    return listRExports(cell.source);
  }
  if (cell.language === 'ts') {
    return [...(listTypeScriptExportPositions(cell.source)?.keys() ?? [])];
  }
  return [];
}

function readPackageImport(cell: Pick<Cell, 'language' | 'source'>, name: string): string | undefined {
  if (cell.language === 'py') {
    const root = pythonParser.parse(cell.source).topNode;
    for (const node of listStatements(root).filter(statement => statement.name === 'ImportStatement')) {
      const statement = cell.source.slice(node.from, node.to);
      const imported = readPythonImport(statement, name);
      if (imported !== undefined) {
        return imported;
      }
    }
  }
  if (cell.language === 'ts') {
    const root = javascriptParser.configure({dialect: 'ts jsx'}).parse(cell.source).topNode;
    for (const node of root.getChildren('ImportDeclaration')) {
      const module = node.getChild('String');
      if (module === null) {
        continue;
      }
      const specifier = cell.source.slice(module.from, module.to);
      const binding = readTypeScriptBinding(cell.source, node, name);
      if (binding !== undefined) {
        return `import ${binding} from ${specifier}`;
      }
    }
  }
  return undefined;
}

function readTypeScriptBinding(source: string, node: SyntaxNode, name: string): string | undefined {
  const direct = node
    .getChildren('VariableDefinition')
    .find(binding => source.slice(binding.from, binding.to) === name);
  if (direct !== undefined) {
    return node.getChild('Star') === null ? name : `* as ${name}`;
  }
  const binding = node
    .getChild('ImportGroup')
    ?.getChildren('VariableDefinition')
    .find(candidate => source.slice(candidate.from, candidate.to) === name);
  if (binding === undefined) {
    return undefined;
  }
  const previous = binding.prevSibling;
  const original = previous?.name === 'as' ? previous.prevSibling : binding;
  return original === null ? undefined : `{${source.slice(original.from, binding.to)}}`;
}

function readPythonImport(statement: string, name: string): string | undefined {
  const clean = statement.replace(/#[^\n]*/g, '').replace(/\\\n/g, '');
  const match = /^(?:from\s+([.\p{ID_Continue}]+)\s+)?import\s+([\s\S]+)$/u.exec(clean);
  if (match === null) {
    return undefined;
  }
  const [, module, entries = ''] = match;
  for (const entry of entries.replace(/[()]/g, '').split(',')) {
    const parts = entry.trim().split(/\s+as\s+/);
    const original = parts[0];
    const bound = parts[1] ?? (module === undefined ? original?.split('.')[0] : original);
    if (bound === name) {
      return module === undefined ? `import ${entry.trim()}` : `from ${module} import ${entry.trim()}`;
    }
  }
  return undefined;
}

function writeCellImport(language: CellLanguage, owner: string, name: string): string | undefined {
  const path = `cell.${owner.replaceAll('-', '_')}`;
  if (language === 'py') {
    return `from ${path} import ${name}`;
  }
  if (language === 'r') {
    return `${name} <- ${path}::${name}`;
  }
  return language === 'ts' ? `import {${name}} from 'cell:${owner}'` : undefined;
}

function checkDefinesName(cell: Pick<Cell, 'language' | 'source'>, name: string): boolean {
  if (cell.language === 'py') {
    return listStatements(pythonParser.parse(cell.source).topNode).some(node => {
      if (!['AssignStatement', 'FunctionDefinition', 'ClassDefinition'].includes(node.name)) {
        return false;
      }
      const binding = node.getChild('VariableName');
      return binding !== null && cell.source.slice(binding.from, binding.to) === name;
    });
  }
  if (cell.language === 'ts') {
    const root = javascriptParser.configure({dialect: 'ts jsx'}).parse(cell.source).topNode;
    return listStatements(root)
      .filter(node => ['VariableDeclaration', 'FunctionDeclaration', 'ClassDeclaration'].includes(node.name))
      .some(node =>
        node
          .getChildren('VariableDefinition')
          .some(binding => cell.source.slice(binding.from, binding.to) === name)
      );
  }
  return (
    cell.language === 'r' &&
    new RegExp(`^${escapeRegExp(name)}\\s*(?:<-|=(?!=))`, 'm').test(blankRStringsAndComments(cell.source))
  );
}

function describeShare(cell: Pick<Cell, 'name' | 'language'>, name: string): string {
  if (cell.language === 'py') {
    return `add \`${name}\` to \`__all__\` in cell \`${cell.name}\``;
  }
  if (cell.language === 'r') {
    return `mark \`${name}\` with \`#' @export\` in cell \`${cell.name}\``;
  }
  return `export \`${name}\` from cell \`${cell.name}\``;
}

function listStatements(root: SyntaxNode): readonly SyntaxNode[] {
  const nodes: SyntaxNode[] = [];
  for (let node = root.firstChild; node !== null; node = node.nextSibling) {
    if (node.name === 'StatementGroup') {
      nodes.push(...listStatements(node));
    } else {
      nodes.push(node);
    }
  }
  return nodes;
}
