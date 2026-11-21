import type {SyntaxNode} from '@lezer/common';
import {parser} from '@lezer/python';

import type {PythonImport} from '#/types/packages.ts';

/**
 * Lists authored absolute roots without deciding which packages provide them.
 * Omits imports containing parser recovery while retaining independent valid imports.
 */
export function listPythonImports(source: string): readonly PythonImport[] {
  const imports: PythonImport[] = [];

  parser.parse(source).iterate({
    enter(node) {
      if (
        node.type.isError ||
        node.name === 'Comment' ||
        node.name === 'String' ||
        node.name === 'FormatString'
      ) {
        return false;
      }
      if (node.name !== 'ImportStatement') {
        return;
      }

      imports.push(...readStatementImports(source, node.node));
      return false;
    }
  });

  return imports;
}

function readStatementImports(source: string, statement: SyntaxNode): readonly PythonImport[] {
  if (findHasParserError(statement)) {
    return [];
  }

  const keyword = statement.firstChild;
  if (keyword?.name === 'from') {
    return readFromImport(source, keyword.nextSibling);
  }
  if (keyword?.name !== 'import' || keyword.nextSibling?.name !== 'VariableName') {
    return [];
  }

  return statement
    .getChildren('VariableName')
    .filter(node => node.prevSibling?.name === 'import' || node.prevSibling?.name === ',')
    .map(node => readImport(source, node));
}

function readFromImport(source: string, root: SyntaxNode['nextSibling']): readonly PythonImport[] {
  if (root?.name !== 'VariableName') {
    return [];
  }
  return [readImport(source, root)];
}

function readImport(source: string, node: SyntaxNode): PythonImport {
  return {module: source.slice(node.from, node.to).normalize('NFKC'), from: node.from, to: node.to};
}

function findHasParserError(node: SyntaxNode): boolean {
  if (node.type.isError) {
    return true;
  }

  const cursor = node.cursor();
  if (!cursor.firstChild()) {
    return false;
  }
  do {
    if (findHasParserError(cursor.node)) {
      return true;
    }
  } while (cursor.nextSibling());
  return false;
}
