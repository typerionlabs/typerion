import type {SyntaxNode} from '@lezer/common';
import {parser as javascriptParser} from '@lezer/javascript';
import {parser as pythonParser} from '@lezer/python';
import type {CellLanguage, Notebook} from '@typerionlabs/format';

import type {CellRenameChange} from '#/types/language.ts';

/*
 * Constants.
 */

const typeScriptParser = javascriptParser.configure({dialect: 'ts'});
const FUNCTION_NODES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunction',
  'FunctionDefinition',
  'LambdaExpression'
]);
const SCOPE_NODES = new Set([...FUNCTION_NODES, 'ClassDefinition', 'ClassDeclaration']);
const DECLARATION_SCOPES = new Set([
  'FunctionDeclaration',
  'FunctionDefinition',
  'ClassDefinition',
  'ClassDeclaration'
]);
const PYTHON_DECLARATIONS = new Set(['FunctionDefinition', 'ClassDefinition', 'ParamList']);
const IMPORT_NODES = new Set(['ImportGroup', 'ImportStatement']);
const IMPORT_SOURCE_SUFFIXES = new Set(['as', '.', 'import']);
const AS_BINDING_NODES = new Set(['WithStatement', 'TryStatement']);
const PATTERN_NODES = new Set([
  'TupleExpression',
  'ArrayExpression',
  'ParenthesizedExpression',
  'ObjectPattern',
  'ArrayPattern'
]);

/*
 * Helpers.
 */

/** Refuses binding capture before any language's rename edits reach the notebook. */
export function describeRenameCollision(
  notebook: Notebook,
  changes: readonly CellRenameChange[],
  newName: string
): string | undefined {
  for (const change of changes) {
    const language = readRenameGrammar(notebook.cells.find(cell => cell.name === change.cell)?.language);
    if (language === undefined) {
      continue;
    }
    const root = readRenameRoot(change.source, language);
    const names: SyntaxNode[] = [];
    root.toTree().iterate({
      enter(ref) {
        if (ref.name === 'VariableName' || ref.name === 'VariableDefinition') {
          names.push(ref.node);
        }
      }
    });
    const uses = names.filter(
      node =>
        checkIsBareName(node, language) &&
        change.edits.some(edit => edit.from === node.from && edit.to === node.to)
    );
    const collision = names.find(node => {
      if (
        change.source.slice(node.from, node.to) !== newName ||
        !checkIsBinding(node, language, change.source) ||
        change.edits.some(edit => edit.from === node.from && edit.to === node.to)
      ) {
        return false;
      }
      const scope = readScope(node, language, change.source);
      return uses.some(use => scope.from <= use.from && scope.to >= use.to);
    });
    if (collision !== undefined) {
      return `Cell \`${change.cell}\` already binds \`${newName}\`. Choose another name.`;
    }
  }
  return undefined;
}

function readRenameGrammar(language: CellLanguage | undefined): 'ts' | 'py' | undefined {
  switch (language) {
    case 'ts':
    case 'py':
      return language;
    case 'md':
    case 'data':
    case 'r':
    case 'lua':
    case 'sql':
    case undefined:
      return undefined;
    default:
      throw new Error(`Unknown rename grammar: ${String(language satisfies never)}`);
  }
}

function readRenameRoot(source: string, language: 'ts' | 'py'): SyntaxNode {
  switch (language) {
    case 'ts':
      return typeScriptParser.parse(source).topNode;
    case 'py':
      return pythonParser.parse(source).topNode;
    default:
      throw new Error(`Unknown rename grammar: ${String(language satisfies never)}`);
  }
}

function checkIsBareName(node: SyntaxNode, language: 'ts' | 'py'): boolean {
  const parent = node.parent;
  if (parent === null || checkIsAliasedPublicName(node, parent)) {
    return false;
  }
  switch (language) {
    case 'ts':
      return true;
    case 'py':
      return parent.name !== 'MemberExpression' || parent.firstChild?.from === node.from;
    default:
      throw new Error(`Unknown rename grammar: ${String(language satisfies never)}`);
  }
}

function checkIsAliasedPublicName(node: SyntaxNode, parent: SyntaxNode): boolean {
  if (parent.name === 'ExportGroup') {
    return node.prevSibling?.name === 'as';
  }
  return IMPORT_NODES.has(parent.name) && node.nextSibling?.name === 'as';
}

function checkIsBinding(node: SyntaxNode, language: 'ts' | 'py', source: string): boolean {
  switch (language) {
    case 'ts':
      return node.name === 'VariableDefinition';
    case 'py':
      break;
    default:
      throw new Error(`Unknown rename grammar: ${String(language satisfies never)}`);
  }
  const parent = node.parent;
  if (parent === null) {
    return false;
  }
  if (PYTHON_DECLARATIONS.has(parent.name)) {
    return true;
  }
  if (parent.name === 'ImportStatement') {
    return checkIsImportBinding(node);
  }
  return checkIsPythonTarget(node, parent, source);
}

function checkIsImportBinding(node: SyntaxNode): boolean {
  const nextName = node.nextSibling?.name ?? '';
  return !IMPORT_SOURCE_SUFFIXES.has(nextName) && node.prevSibling?.name !== 'from';
}

function checkIsPythonTarget(node: SyntaxNode, parent: SyntaxNode, source: string): boolean {
  if (AS_BINDING_NODES.has(parent.name) && node.prevSibling?.name === 'as') {
    return true;
  }
  const next = node.nextSibling;
  if (next?.name === 'AssignOp' && source.slice(next.from, next.to) === ':=') {
    return true;
  }
  if (parent.name.endsWith('ComprehensionExpression')) {
    return checkIsComprehensionTarget(node, parent);
  }
  return checkIsAssignmentTarget(node);
}

function checkIsAssignmentTarget(node: SyntaxNode): boolean {
  for (let current: SyntaxNode | null = node; current !== null; current = current.parent) {
    const statement = current.parent;
    if (statement === null) {
      return false;
    }
    const end = readTargetEnd(statement);
    if (end !== undefined) {
      return node.to <= end && checkIsBareName(node, 'py');
    }
    if (current !== node && !PATTERN_NODES.has(current.name)) {
      return false;
    }
  }
  return false;
}

function checkIsComprehensionTarget(node: SyntaxNode, parent: SyntaxNode): boolean {
  const keyword = parent.getChild('for');
  const end = parent.getChild('in');
  return keyword !== null && end !== null && keyword.to <= node.from && node.to <= end.from;
}

function readTargetEnd(statement: SyntaxNode): number | undefined {
  switch (statement.name) {
    case 'AssignStatement':
    case 'UpdateStatement':
      return (statement.getChild('AssignOp') ?? statement.getChild('UpdateOp'))?.from;
    case 'ForStatement':
      return statement.getChild('in')?.from;
    default:
      return undefined;
  }
}

function readScope(node: SyntaxNode, language: 'ts' | 'py', source: string): SyntaxNode {
  const parent = node.parent;
  if (parent === null) {
    return node;
  }
  const start = DECLARATION_SCOPES.has(parent.name) ? parent.parent : parent;
  switch (language) {
    case 'ts':
      return findScope(start, readTypeScriptBoundary(node), 'local') ?? node;
    case 'py': {
      // Assignment expressions in comprehensions bind in the containing scope.
      const comprehensionScope = parent.name === 'NamedExpression' ? 'outer' : 'local';
      const scope = findScope(start, 'function', comprehensionScope) ?? node;
      return readGlobalBindingScope(scope, node, source);
    }
    default:
      throw new Error(`Unknown rename grammar: ${String(language satisfies never)}`);
  }
}

function readGlobalBindingScope(scope: SyntaxNode, node: SyntaxNode, source: string): SyntaxNode {
  if (!checkHasGlobalDeclaration(scope, node, source)) {
    return scope;
  }
  let moduleScope = scope;
  while (moduleScope.parent !== null) {
    moduleScope = moduleScope.parent;
  }
  return moduleScope;
}

function checkHasGlobalDeclaration(scope: SyntaxNode, node: SyntaxNode, source: string): boolean {
  if (scope.name !== 'FunctionDefinition') {
    return false;
  }
  const name = source.slice(node.from, node.to);
  let hasGlobalDeclaration = false;
  scope.cursor().iterate(ref => {
    if (ref.from !== scope.from && SCOPE_NODES.has(ref.name)) {
      return false;
    }
    if (ref.name !== 'ScopeStatement' || ref.node.getChild('global') === null) {
      return;
    }
    hasGlobalDeclaration ||= ref.node
      .getChildren('VariableName')
      .some(binding => source.slice(binding.from, binding.to) === name);
  });
  return hasGlobalDeclaration;
}

function readTypeScriptBoundary(node: SyntaxNode): 'block' | 'function' {
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.name === 'VariableDeclaration') {
      return parent.getChild('var') === null ? 'block' : 'function';
    }
    if (!PATTERN_NODES.has(parent.name)) {
      return 'block';
    }
  }
  return 'block';
}

function findScope(
  start: SyntaxNode | null,
  boundary: 'block' | 'function',
  comprehensionScope: 'local' | 'outer'
): SyntaxNode | undefined {
  for (let parent = start; parent !== null; parent = parent.parent) {
    if (
      parent.name === 'Script' ||
      SCOPE_NODES.has(parent.name) ||
      (comprehensionScope === 'local' && parent.name.endsWith('ComprehensionExpression'))
    ) {
      return parent;
    }
    if (boundary === 'block' && parent.name === 'Block') {
      return parent;
    }
  }
  return undefined;
}
