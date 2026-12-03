import type {SyntaxNode} from '@lezer/common';
import {parser} from '@lezer/python';

/*
 * Types.
 */

type ExportName = {readonly name: string; readonly from: number; readonly to: number};

/*
 * Constants.
 */

const IDENTIFIER_PATTERN = /^[_\p{ID_Start}][_\p{ID_Continue}]*$/u;
const STRING_PATTERN = /^(r|u)?('''|"""|'|")([\s\S]*)\2$/i;
const ESCAPE_PATTERN = /\\(?:x([\da-f]{2})|u([\da-f]{4})|U([\da-f]{8})|([0-7]{1,3})|\r?\n)/gi;

/** The final literal exports, or an explicit unknown when code computes or mutates the list. */
export function readPythonExports(source: string): {
  readonly names: readonly string[];
  readonly isDynamic: boolean;
} {
  const names = readExportNames(source);
  return {names: names?.map(entry => entry.name) ?? [], isDynamic: names === undefined};
}

/** Names shared by literal assignments and updates, in Python's execution order. */
export function listPythonExports(source: string): readonly string[] {
  return readPythonExports(source).names;
}

/** Sets can change iteration order with a Python process's hash seed. */
export function checkHasPythonSets(source: string): boolean {
  let hasSets = false;
  parser.parse(source).iterate({
    enter(node) {
      if (hasSets) {
        return false;
      }
      const callee = node.node.firstChild;
      if (
        node.name === 'SetExpression' ||
        node.name === 'SetComprehensionExpression' ||
        (node.name === 'CallExpression' &&
          callee?.name === 'VariableName' &&
          source.slice(callee.from, callee.to).normalize('NFKC') === 'set')
      ) {
        hasSets = true;
        return false;
      }
    }
  });
  return hasSets;
}

/** The unique literal token for a shared name, when renaming it needs no computation. */
export function findPythonExportName(source: string, name: string): {from: number; to: number} | undefined {
  const names = readExportNames(source)?.filter(entry => entry.name === name);
  const only = names?.[0];
  if (names?.length !== 1 || only === undefined || source.slice(only.from, only.to) !== name) {
    return undefined;
  }
  return {from: only.from, to: only.to};
}

/*
 * Helpers.
 */

function readExportNames(source: string): readonly ExportName[] | undefined {
  return readNodeExports(source, parser.parse(source).topNode, []);
}

function readNodeExports(
  source: string,
  node: SyntaxNode,
  previous: readonly ExportName[] | undefined
): readonly ExportName[] | undefined {
  if (['String', 'Comment', 'FormatString'].includes(node.name)) {
    return previous;
  }
  const first = node.firstChild;
  if (['AssignStatement', 'UpdateStatement'].includes(node.name) && checkIsAllName(source, first)) {
    return readAssignmentExports(source, node, previous);
  }
  if (node.name === 'CallExpression' && checkIsAllMember(source, first)) {
    return readCallExports(source, node, previous);
  }
  if (node.name === 'VariableName' && checkIsAllName(source, node)) {
    return undefined;
  }
  return [...listChildren(node)].reduce<readonly ExportName[] | undefined>(
    (names, child) => readNodeExports(source, child, names),
    previous
  );
}

function checkIsAllName(source: string, node: SyntaxNode | null): boolean {
  return node?.name === 'VariableName' && source.slice(node.from, node.to).normalize('NFKC') === '__all__';
}

function checkIsAllMember(source: string, node: SyntaxNode | null): boolean {
  return node?.name === 'MemberExpression' && checkIsAllName(source, node.firstChild);
}

function readAssignmentExports(
  source: string,
  node: SyntaxNode,
  previous: readonly ExportName[] | undefined
): readonly ExportName[] | undefined {
  if (!checkIsTopLevel(node)) {
    return undefined;
  }
  const children = [...listChildren(node)];
  const operator = children.findIndex(child => child.name === 'AssignOp' || child.name === 'UpdateOp');
  const value = children[operator + 1];
  if (operator < 0 || value === undefined || operator + 2 !== children.length) {
    return undefined;
  }
  const names = readLiteralNames(source, value);
  if (node.name === 'AssignStatement') {
    return names;
  }
  const token = children[operator]!;
  return source.slice(token.from, token.to) === '+=' && previous !== undefined && names !== undefined
    ? [...previous, ...names]
    : undefined;
}

function readCallExports(
  source: string,
  node: SyntaxNode,
  previous: readonly ExportName[] | undefined
): readonly ExportName[] | undefined {
  if (!checkIsTopLevel(node.parent ?? node) || previous === undefined) {
    return undefined;
  }
  const member = node.firstChild!;
  const method = member.lastChild!;
  const args = node.lastChild!;
  const values = [...listChildren(args)].filter(child => !['(', ')', ',', 'Comment'].includes(child.name));
  const value = values[0];
  if (value === undefined || values.length !== 1) {
    return undefined;
  }
  const added = readCallNames(source, value, source.slice(method.from, method.to));
  return added === undefined ? undefined : [...previous, ...added];
}

function readCallNames(source: string, value: SyntaxNode, method: string): readonly ExportName[] | undefined {
  if (method === 'append') {
    const name = readLiteralName(source, value);
    return name === undefined ? undefined : [name];
  }
  return method === 'extend' ? readLiteralNames(source, value) : undefined;
}

function checkIsTopLevel(node: SyntaxNode): boolean {
  const parent = node.parent;
  return parent?.name === 'Script' || (parent?.name === 'StatementGroup' && checkIsTopLevel(parent));
}

function readLiteralNames(source: string, node: SyntaxNode): readonly ExportName[] | undefined {
  if (node.name === 'BinaryExpression') {
    return readConcatenatedNames(source, node);
  }
  if (node.name !== 'ArrayExpression' && node.name !== 'TupleExpression') {
    return undefined;
  }
  const values = [...listChildren(node)].filter(
    child => !['[', ']', '(', ')', ',', 'Comment'].includes(child.name)
  );
  const names = values.map(child => readLiteralName(source, child));
  return names.every(name => name !== undefined) ? names : undefined;
}

function readConcatenatedNames(source: string, node: SyntaxNode): readonly ExportName[] | undefined {
  const [left, operator, right] = [...listChildren(node)];
  if (
    left === undefined ||
    right === undefined ||
    operator === undefined ||
    source.slice(operator.from, operator.to) !== '+'
  ) {
    return undefined;
  }
  const before = readLiteralNames(source, left);
  const after = readLiteralNames(source, right);
  return before === undefined || after === undefined ? undefined : [...before, ...after];
}

function readLiteralName(source: string, node: SyntaxNode): ExportName | undefined {
  if (node.name !== 'String') {
    return undefined;
  }
  const match = STRING_PATTERN.exec(source.slice(node.from, node.to));
  if (match === null) {
    return undefined;
  }
  const [, prefix = '', quote = '', body = ''] = match;
  const name = prefix.toLowerCase() === 'r' ? body : body.replace(ESCAPE_PATTERN, decodeEscape);
  if (!IDENTIFIER_PATTERN.test(name)) {
    return undefined;
  }
  const from = node.from + prefix.length + quote.length;
  return {name, from, to: node.to - quote.length};
}

function decodeEscape(
  _whole: string,
  hex: string | undefined,
  unicode: string | undefined,
  wide: string | undefined,
  octal: string | undefined
): string {
  const digits = hex ?? unicode ?? wide;
  if (digits !== undefined) {
    const codepoint = Number.parseInt(digits, 16);
    return codepoint <= 0x10ffff ? String.fromCodePoint(codepoint) : '\\';
  }
  return octal === undefined ? '' : String.fromCodePoint(Number.parseInt(octal, 8));
}

function* listChildren(node: SyntaxNode): Generator<SyntaxNode> {
  const cursor = node.cursor();
  if (cursor.firstChild()) {
    do {
      yield cursor.node;
    } while (cursor.nextSibling());
  }
}
