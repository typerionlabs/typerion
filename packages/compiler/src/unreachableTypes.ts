import {parser} from '@lezer/javascript';
import {listTypeScriptImports} from '@typerionlabs/format/cells';

import {computeOffset, computePosition} from '#/sourcePositions.ts';
import type {TypeScriptDiagnostic, TypeScriptSession} from '#/types/compile.ts';

/*
 * Types.
 */

type SyntaxNode = ReturnType<typeof typeScriptParser.parse>['topNode'];
type SourceTree = {readonly source: string; readonly root: SyntaxNode};

/*
 * Constants.
 */

const typeScriptParser = parser.configure({dialect: 'ts jsx'});
const INFERENCE_CODES = new Set([7006, 7031, 2347, 2694, 2709]);
const UNKNOWN_CODE = 18046;
const DECLARATIONS = new Set([
  'ImportDeclaration',
  'VariableDeclaration',
  'FunctionDeclaration',
  'TypeAliasDeclaration',
  'ParamList'
]);
const REFERENCE_NODES = new Set(['VariableName', 'TypeName']);
const CALL_NODES = new Set(['CallExpression']);
const ARGUMENT_NODES = new Set(['VariableName']);
const INFERENCE_CONTEXTS = new Set([
  'CallExpression',
  'TypeAnnotation',
  'TypeAliasDeclaration',
  'VariableDeclaration'
]);
const STRING_NODES = new Set(['String']);
const MODULE_NODES = new Set(['ImportDeclaration', 'ExportDeclaration', 'DynamicImport', 'ImportType']);

/*
 * Helpers.
 */

/**
 * Authored imports can become `any`. Compiler-injected modules retain their own missing-module
 * diagnostics because they also supply compiler-specific namespaces, such as JSX intrinsics.
 */
export function computeUnreachableImports(
  files: ReadonlyMap<string, string>,
  unreachable: ReadonlySet<string>
): ReadonlySet<string> {
  if (unreachable.size === 0) {
    return unreachable;
  }
  const imported = new Set<string>();
  for (const source of files.values()) {
    for (const literal of listNodes(typeScriptParser.parse(source).topNode, STRING_NODES)) {
      if (literal.parent === null || !MODULE_NODES.has(literal.parent.name)) {
        continue;
      }
      const specifier = listTypeScriptImports(`import(${source.slice(literal.from, literal.to)});`)?.[0]
        ?.specifier;
      if (specifier !== undefined && unreachable.has(specifier)) {
        imported.add(specifier);
      }
    }
  }
  return imported;
}

/**
 * Missing declarations cannot supply callback types or type guards. Keep independently checkable
 * errors, and omit inference errors only when their expression reaches an unavailable import.
 * @sideEffect Queries the session's definitions to follow aliases and lexical scopes.
 */
export function filterUnreachableTypeDiagnostics(
  diagnostics: readonly TypeScriptDiagnostic[],
  files: ReadonlyMap<string, string>,
  session: TypeScriptSession,
  unreachable: ReadonlySet<string>
): readonly TypeScriptDiagnostic[] {
  if (unreachable.size === 0) {
    return diagnostics;
  }
  const trees = new Map<string, SourceTree>();
  const readTree = (path: string): SourceTree | undefined => {
    const source = files.get(path);
    if (source === undefined) {
      return undefined;
    }
    const tree = trees.get(path) ?? {source, root: typeScriptParser.parse(source).topNode};
    trees.set(path, tree);
    return tree;
  };
  const readDefinitions = (path: string, node: SyntaxNode) => {
    const tree = readTree(path);
    return tree === undefined ? [] : session.definition(path, computePosition(tree.source, node.from));
  };
  const checkDepends = (path: string, node: SyntaxNode, visited = new Set<string>()): boolean => {
    const tree = readTree(path);
    if (tree === undefined) {
      return false;
    }
    return listNodes(node, REFERENCE_NODES).some(reference =>
      readDefinitions(path, reference).some(location => {
        const target = readTree(location.path);
        if (target === undefined) {
          return false;
        }
        const offset = computeOffset(target.source, location.range.start);
        const selected = target.source.slice(offset, computeOffset(target.source, location.range.end));
        if (unreachable.has(selected.slice(1, -1))) {
          return true;
        }
        const key = `${location.path}:${offset}`;
        if (visited.has(key)) {
          return false;
        }
        visited.add(key);
        const declaration = findAncestor(target.root.resolveInner(offset, 1), DECLARATIONS);
        return (
          declaration !== undefined &&
          declaration.name !== 'ParamList' &&
          checkDepends(location.path, readContract(declaration, offset), visited)
        );
      })
    );
  };
  const checkLostGuard = (path: string, node: SyntaxNode): boolean => {
    const definitions = readDefinitions(path, node);
    const tree = readTree(path);
    if (tree === undefined) {
      return false;
    }
    return listAncestors(node).some(ancestor => {
      if (ancestor.name !== 'IfStatement') {
        return false;
      }
      const condition = ancestor.getChild('ParenthesizedExpression');
      const alternative = ancestor.getChild('else');
      if (condition === null || (alternative !== null && node.from > alternative.from)) {
        return false;
      }
      return listNodes(condition, CALL_NODES).some(call => {
        const callee = call.firstChild;
        const args = call.getChild('ArgList');
        if (!checkCanNarrow(call, node, condition, tree.source)) {
          return false;
        }
        if (callee === null || args === null || !checkDepends(path, callee)) {
          return false;
        }
        return listNodes(args, ARGUMENT_NODES).some(argument =>
          readDefinitions(path, argument).some(location =>
            definitions.some(
              definition =>
                definition.path === location.path &&
                definition.range.start.line === location.range.start.line &&
                definition.range.start.character === location.range.start.character
            )
          )
        );
      });
    });
  };
  return diagnostics.filter(diagnostic => {
    const path = diagnostic.fileName;
    if (path === undefined || (!INFERENCE_CODES.has(diagnostic.code) && diagnostic.code !== UNKNOWN_CODE)) {
      return true;
    }
    const tree = readTree(path);
    if (tree === undefined) {
      return true;
    }
    const node = tree.root.resolveInner(diagnostic.pos, 1);
    if (diagnostic.code === UNKNOWN_CODE) {
      return !checkLostGuard(path, node);
    }
    const context = findAncestor(node, INFERENCE_CONTEXTS);
    if (context === undefined) {
      return true;
    }
    const expression =
      context.name === 'CallExpression' ? context.firstChild : readContract(context, node.from);
    return expression === null || !checkDepends(path, expression);
  });
}

function checkCanNarrow(call: SyntaxNode, use: SyntaxNode, condition: SyntaxNode, source: string): boolean {
  if (use.from < call.to) {
    return false;
  }
  for (
    let current = call.parent;
    current !== null && current.from > condition.from;
    current = current.parent
  ) {
    if (current.name === 'ParenthesizedExpression') {
      continue;
    }
    const operator = current.getChild('LogicOp');
    if (
      current.name !== 'BinaryExpression' ||
      operator === null ||
      source.slice(operator.from, operator.to) !== '&&'
    ) {
      return false;
    }
  }
  return true;
}

/** The selected binding's declared type or initializer, without sibling bindings. */
function readContract(declaration: SyntaxNode, offset: number): SyntaxNode {
  if (declaration.name === 'FunctionDeclaration') {
    return declaration.getChild('TypeAnnotation') ?? declaration;
  }
  if (declaration.name !== 'VariableDeclaration') {
    return declaration;
  }
  const parts: SyntaxNode[] = [];
  for (let part = declaration.firstChild; part !== null; part = part.nextSibling) {
    parts.push(part);
  }
  const start = parts.findLastIndex(part => part.name === ',' && part.to <= offset) + 1;
  const end = parts.findIndex(part => part.name === ',' && part.from >= offset);
  const binding = parts.slice(start, end < 0 ? undefined : end);
  const equals = binding.findIndex(part => part.name === 'Equals');
  return binding.find(part => part.name === 'TypeAnnotation') ?? binding[equals + 1] ?? declaration;
}

function findAncestor(node: SyntaxNode, names: ReadonlySet<string>): SyntaxNode | undefined {
  for (let current: SyntaxNode | null = node; current !== null; current = current.parent) {
    if (names.has(current.name)) {
      return current;
    }
  }
  return undefined;
}

function listAncestors(node: SyntaxNode): readonly SyntaxNode[] {
  const ancestors: SyntaxNode[] = [];
  for (let current: SyntaxNode | null = node; current !== null; current = current.parent) {
    ancestors.push(current);
  }
  return ancestors;
}

function listNodes(node: SyntaxNode, names: ReadonlySet<string>): readonly SyntaxNode[] {
  const nodes: SyntaxNode[] = [];
  const cursor = node.cursor();
  // A Lezer cursor can leave its starting node, so stop before its siblings.
  do {
    if (names.has(cursor.name)) {
      nodes.push(cursor.node);
    }
  } while (cursor.next() && cursor.to <= node.to);
  return nodes;
}
