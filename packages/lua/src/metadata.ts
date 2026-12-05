import {parse} from 'luaparse';
import type {AssignmentStatement, Expression, IfStatement, LocalStatement, Statement} from 'luaparse';

/*
 * Types.
 */

export type Metadata = string | number | boolean | null | {[key: string]: Metadata};
export type Table = {[key: string]: Metadata};
type Scope = {locals: Table; parent?: Scope};
type Context = {scope: Scope; globals: Table};
type TableExpression = Extract<Expression, {type: 'TableConstructorExpression'}>;
type BinaryExpression = Extract<Expression, {type: 'BinaryExpression'}>;
type LogicalExpression = Extract<Expression, {type: 'LogicalExpression'}>;
type CallExpression = Extract<Expression, {type: 'CallExpression'}>;
type ScalarLiteral = Extract<
  Expression,
  {type: 'StringLiteral' | 'NumericLiteral' | 'BooleanLiteral' | 'NilLiteral'}
>;

export function table(value: Metadata | undefined, context: string): Table {
  if (value === null || typeof value !== 'object') {
    throw new Error(`LuaRocks ${context} must be a static table.`);
  }
  return value;
}

export function parseMetadata(source: string): Table {
  const chunk = parse(source, {encodingMode: 'pseudo-latin1', luaVersion: '5.1'});
  const context: Context = {
    scope: {locals: Object.create(null) as Table},
    globals: Object.create(null) as Table
  };
  interpret(chunk.body, context);
  return context.globals;
}

/*
 * Helpers.
 */

function literal(node: Expression, context: Context): Metadata {
  if (isScalarLiteral(node)) {
    return node.value;
  }
  switch (node.type) {
    case 'Identifier':
      return identifierValue(node.name, context);
    case 'TableConstructorExpression':
      return evaluateTable(node, context);
    case 'BinaryExpression':
      return evaluateBinary(node, context);
    case 'LogicalExpression':
      return evaluateLogical(node, context);
    case 'CallExpression':
      return evaluateFormat(node, context);
    default:
      throw new Error(`Unsupported executable LuaRocks metadata expression: ${node.type}.`);
  }
}

function isScalarLiteral(node: Expression): node is ScalarLiteral {
  return (
    node.type === 'StringLiteral' ||
    node.type === 'NumericLiteral' ||
    node.type === 'BooleanLiteral' ||
    node.type === 'NilLiteral'
  );
}

function localScope(name: string, scope: Scope | undefined): Scope | undefined {
  while (scope !== undefined) {
    if (Object.hasOwn(scope.locals, name)) {
      return scope;
    }
    scope = scope.parent;
  }
  return undefined;
}

function identifierValue(name: string, context: Context): Metadata {
  const scope = localScope(name, context.scope);
  const value = scope === undefined ? context.globals[name] : scope.locals[name];
  if (value === undefined) {
    throw new Error(`Unknown LuaRocks metadata identifier: ${name}.`);
  }
  return value;
}

function evaluateTable(node: TableExpression, context: Context): Table {
  const result: Table = Object.create(null) as Table;
  const index = {value: 1};
  for (const field of node.fields) {
    const key = fieldKey(field, index, context);
    if (Object.hasOwn(result, key)) {
      throw new Error(`Duplicate LuaRocks metadata key ${key}.`);
    }
    result[key] = literal(field.value, context);
  }
  return result;
}

function fieldKey(
  field: TableExpression['fields'][number],
  index: {value: number},
  context: Context
): string {
  if (field.type === 'TableValue') {
    return String(index.value++);
  }
  if (field.type === 'TableKeyString') {
    return field.key.name;
  }
  const key = literal(field.key, context);
  if (typeof key !== 'string' && typeof key !== 'number') {
    throw new Error('LuaRocks metadata table key must be a string or number.');
  }
  return String(key);
}

function evaluateBinary(node: BinaryExpression, context: Context): Metadata {
  const left = literal(node.left, context);
  const right = literal(node.right, context);
  if (node.operator === '==' || node.operator === '~=') {
    return node.operator === '==' ? left === right : left !== right;
  }
  if (
    node.operator === '..' &&
    (typeof left === 'string' || typeof left === 'number') &&
    (typeof right === 'string' || typeof right === 'number')
  ) {
    return String(left) + String(right);
  }
  throw new Error(`Unsupported LuaRocks metadata operator: ${node.operator}.`);
}

function evaluateLogical(node: LogicalExpression, context: Context): Metadata {
  const left = literal(node.left, context);
  const truthy = left !== false && left !== null;
  if ((node.operator === 'and' && truthy) || (node.operator === 'or' && !truthy)) {
    return literal(node.right, context);
  }
  return left;
}

function evaluateFormat(node: CallExpression, context: Context): string {
  if (
    node.base.type !== 'MemberExpression' ||
    node.base.indexer !== ':' ||
    node.base.identifier.name !== 'format'
  ) {
    throw new Error('Unsupported executable LuaRocks metadata expression: CallExpression.');
  }
  const format = literal(node.base.base, context);
  if (typeof format !== 'string') {
    throw new Error('LuaRocks metadata format must be a static string.');
  }
  const args = node.arguments.map(argument => literal(argument, context));
  const index = {value: 0};
  return format.replace(/%([%s]|.)/g, (_, specifier: string) => {
    if (specifier === '%') {
      return '%';
    }
    const argument = args[index.value++];
    if (specifier !== 's' || (typeof argument !== 'string' && typeof argument !== 'number')) {
      throw new Error('Unsupported LuaRocks metadata format conversion.');
    }
    return String(argument);
  });
}

function interpret(statements: readonly Statement[], context: Context): void {
  for (const statement of statements) {
    if (statement.type === 'LocalStatement' || statement.type === 'AssignmentStatement') {
      interpretAssignment(statement, context);
      continue;
    }
    if (statement.type === 'IfStatement') {
      interpretIf(statement, context);
      continue;
    }
    throw new Error(`Unsupported executable LuaRocks metadata statement: ${statement.type}.`);
  }
}

function interpretAssignment(statement: LocalStatement | AssignmentStatement, context: Context): void {
  if (statement.variables.length !== statement.init.length) {
    throw new Error('Unsupported LuaRocks metadata assignment.');
  }
  const values = statement.init.map(node => literal(node, context));
  for (const [index, variable] of statement.variables.entries()) {
    const value = values[index]!;
    if (variable.type === 'Identifier') {
      const target =
        statement.type === 'LocalStatement'
          ? context.scope.locals
          : (localScope(variable.name, context.scope)?.locals ?? context.globals);
      target[variable.name] = value;
      continue;
    }
    if (variable.type === 'MemberExpression' && variable.indexer === '.') {
      table(literal(variable.base, context), 'assignment target')[variable.identifier.name] = value;
      continue;
    }
    throw new Error('Unsupported LuaRocks metadata assignment.');
  }
}

function interpretIf(statement: IfStatement, context: Context): void {
  for (const clause of statement.clauses) {
    if (clause.type === 'ElseClause') {
      interpret(clause.body, {
        scope: {locals: Object.create(null) as Table, parent: context.scope},
        globals: context.globals
      });
      return;
    }
    const condition = literal(clause.condition, context);
    if (condition !== false && condition !== null) {
      interpret(clause.body, {
        scope: {locals: Object.create(null) as Table, parent: context.scope},
        globals: context.globals
      });
      return;
    }
  }
}
