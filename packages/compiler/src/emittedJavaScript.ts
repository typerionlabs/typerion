import {parse} from 'acorn';
import type {Expression, ModuleDeclaration, Node, Pattern, Program, Statement} from 'acorn';

import {guardLoops, LOOP_TYPES} from '#/loopGuard.ts';
import type {LoopNode} from '#/loopGuard.ts';

/*
 * Types.
 */

export type EmittedModule = {
  readonly javascript: string;
  readonly exportNames: readonly string[];
  /** Bare-star exports need the target's catalog before their names are known. */
  readonly exportAllSpecifiers: readonly string[];
  readonly importSpecifiers: readonly string[];
  /** Whether the module names something with the loop guard's prefix, which could turn the guard off. */
  readonly usesReservedName: boolean;
};

/*
 * Constants.
 */

/** The prefix of the names the loop guard declares, which no cell's own code may use. */
export const RESERVED_PREFIX = '__typerion';

const MODULE_SOURCE_TYPES: Readonly<Record<string, true>> = {
  ImportDeclaration: true,
  ImportExpression: true,
  ExportAllDeclaration: true,
  ExportNamedDeclaration: true
};

/** `undefined` for JavaScript that doesn't parse, which only a cell's already reported syntax error gives. */
export function readEmittedModule(javascript: string): EmittedModule | undefined {
  const program = parseModule(javascript);
  if (program === undefined) {
    return undefined;
  }
  const loops: LoopNode[] = [];
  const imports: {readonly at: number; readonly specifier: string}[] = [];
  let usesReservedName = false;
  walk(program, node => {
    usesReservedName ||= checkIsReservedName(node);
    if (LOOP_TYPES.has(node.type)) {
      loops.push(node as LoopNode);
    }
    const specifier = readImportSource(node);
    if (specifier !== undefined) {
      imports.push({at: node.start, specifier});
    }
  });
  const exportNames: string[] = [];
  const exportAllSpecifiers: string[] = [];
  for (const statement of program.body) {
    exportNames.push(...listExportNames(statement));
    if (
      statement.type === 'ExportAllDeclaration' &&
      (statement.exported === null || statement.exported === undefined) &&
      typeof statement.source.value === 'string'
    ) {
      exportAllSpecifiers.push(statement.source.value);
    }
  }
  return {
    javascript: guardLoops(javascript, loops),
    exportNames,
    exportAllSpecifiers,
    importSpecifiers: imports.toSorted((left, right) => left.at - right.at).map(entry => entry.specifier),
    usesReservedName
  };
}

/*
 * Helpers.
 */

function parseModule(javascript: string): Program | undefined {
  try {
    return parse(javascript, {ecmaVersion: 'latest', sourceType: 'module'});
  } catch {
    return undefined;
  }
}

function listExportNames(statement: Statement | ModuleDeclaration): readonly string[] {
  if (statement.type === 'ExportDefaultDeclaration') {
    return ['default'];
  }
  if (statement.type === 'ExportAllDeclaration') {
    return statement.exported === null || statement.exported === undefined
      ? []
      : [readModuleExportName(statement.exported)];
  }
  if (statement.type !== 'ExportNamedDeclaration') {
    return [];
  }
  const {declaration} = statement;
  const declared = declaration === null || declaration === undefined ? [] : listDeclaredNames(declaration);
  return [...declared, ...statement.specifiers.map(specifier => readModuleExportName(specifier.exported))];
}

function listDeclaredNames(declaration: Statement): readonly string[] {
  if (declaration.type === 'VariableDeclaration') {
    return declaration.declarations.flatMap(declarator => listBoundNames(declarator.id));
  }
  if (declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') {
    return [declaration.id.name];
  }
  return [];
}

function listBoundNames(pattern: Pattern): readonly string[] {
  switch (pattern.type) {
    case 'Identifier':
      return [pattern.name];
    case 'ObjectPattern':
      return pattern.properties.flatMap(property =>
        property.type === 'RestElement' ? listBoundNames(property.argument) : listBoundNames(property.value)
      );
    case 'ArrayPattern':
      return pattern.elements.flatMap(element => (element === null ? [] : listBoundNames(element)));
    case 'RestElement':
      return listBoundNames(pattern.argument);
    case 'AssignmentPattern':
      return listBoundNames(pattern.left);
    default:
      return [];
  }
}

function readModuleExportName(name: Node & {readonly type: string}): string {
  const {name: identifier, value} = name as {readonly name?: unknown; readonly value?: unknown};
  return String(identifier ?? value);
}

function checkIsReservedName(node: Node): boolean {
  const {name} = node as {readonly name?: unknown};
  return node.type === 'Identifier' && typeof name === 'string' && name.startsWith(RESERVED_PREFIX);
}

function readImportSource(node: Node): string | undefined {
  if (!Object.hasOwn(MODULE_SOURCE_TYPES, node.type)) {
    return undefined;
  }
  const {source} = node as {readonly source?: Expression | null};
  if (source?.type === 'Literal' && typeof source.value === 'string') {
    return source.value;
  }
  if (source?.type === 'TemplateLiteral' && source.expressions.length === 0) {
    return source.quasis[0]?.value.cooked ?? undefined;
  }
  return undefined;
}

/** @sideEffect Calls `visit` on every node. */
function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  for (const value of Object.values(node)) {
    const children: readonly unknown[] = Array.isArray(value) ? value : [value];
    for (const child of children) {
      if (
        typeof child === 'object' &&
        child !== null &&
        typeof (child as {type?: unknown}).type === 'string'
      ) {
        walk(child as Node, visit);
      }
    }
  }
}
