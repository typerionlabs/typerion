import {CALENDAR_DATE_TYPE, CLOCK_TIME_TYPE} from '@typerionlabs/format/temporal';

import type {NamedPythonTypeReader, PythonDataType} from '#/types/python.ts';

/*
 * Constants.
 */

const NUMBER: PythonDataType = {kind: 'scalar', typescript: 'number', origin: 'builtins'};
const BIGINT: PythonDataType = {kind: 'scalar', typescript: 'bigint', origin: 'builtins'};
const BOOLEAN: PythonDataType = {kind: 'scalar', typescript: 'boolean', origin: 'builtins'};
const STRING: PythonDataType = {kind: 'scalar', typescript: 'string', origin: 'builtins'};
const NONE: PythonDataType = {kind: 'scalar', typescript: 'null', origin: 'types'};
const DATE: PythonDataType = {kind: 'scalar', typescript: 'Date', origin: 'datetime'};
const CALENDAR_DATE: PythonDataType = {kind: 'scalar', typescript: CALENDAR_DATE_TYPE, origin: 'datetime'};
const TIME: PythonDataType = {kind: 'scalar', typescript: CLOCK_TIME_TYPE, origin: 'datetime'};
// `int` and `float` shares follow TypeScript's `number` contract, as an author reads them. An `int` that
// holds `True`, or a value past 2^53, still arrives as a boolean or a `bigint`.
const SCALARS: ReadonlyMap<string, PythonDataType> = new Map<string, PythonDataType>([
  ['int', NUMBER],
  ['float', NUMBER],
  ['float*', NUMBER],
  ['str', STRING],
  ['bool', BOOLEAN],
  ['bytes', {kind: 'scalar', typescript: 'Uint8Array', origin: 'builtins'}],
  ['None', NONE],
  ['LiteralString', STRING],
  ['date', CALENDAR_DATE],
  ['time', TIME],
  ['datetime', DATE],
  ['datetime.date', CALENDAR_DATE],
  ['datetime.time', TIME],
  ['datetime.datetime', DATE]
]);
const MAX_SAFE_INTEGER = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_INTEGER = -MAX_SAFE_INTEGER;
const STRING_LITERAL_PATTERN = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/s;
const INTEGER_LITERAL_PATTERN = /^[+-]?\d+$/;
const GENERIC_PATTERN = /^([\w.]+)\[([\s\S]*)\]$/;
const QUOTES = `"'`;
const BRACKET_DELTAS: ReadonlyMap<string, number> = new Map([
  ['[', 1],
  ['<', 1],
  [']', -1],
  ['>', -1]
]);
const GENERIC_ALIASES: ReadonlyMap<string, string> = new Map([
  ['Tuple', 'tuple'],
  ['List', 'list'],
  ['Dict', 'dict']
]);

/**
 * Keeps the native type structure so every nominal member can have its ownership checked. A bare class
 * name that is no scalar reads through `readNamed`.
 */
export function parsePythonDataType(
  revealed: string,
  readNamed?: NamedPythonTypeReader
): PythonDataType | undefined {
  const type = revealed.trim();
  const union = splitTopLevel(type, '|');
  if (union === undefined || union.some(part => part === '')) {
    return undefined;
  }
  if (union.length > 1) {
    return parseUnion(union, readNamed);
  }
  const generic = GENERIC_PATTERN.exec(type);
  if (generic === null) {
    return SCALARS.get(type.replace(/^(?:typing\.|builtins\.)/, '')) ?? readNamed?.(type);
  }
  const name = (generic[1] ?? '').replace(/^(?:typing\.|collections\.abc\.|builtins\.)/, '');
  const args = splitTopLevel(generic[2] ?? '', ',');
  if (args === undefined || args.some(part => part === '')) {
    return undefined;
  }
  return parseGeneric(GENERIC_ALIASES.get(name) ?? name, args, readNamed);
}

/** Formats only supported data shapes, independently of ty's display spelling. */
export function formatPythonDataType(type: PythonDataType): string {
  switch (type.kind) {
    case 'scalar':
      return type.typescript;
    case 'union': {
      const members = new Set<string>();
      collectUnionMembers(type, members);
      return [...members].join(' | ');
    }
    case 'array': {
      const element = formatPythonDataType(type.element);
      return type.element.kind === 'union' ? `(${element})[]` : `${element}[]`;
    }
    case 'tuple':
      return `[${type.elements.map(formatPythonDataType).join(', ')}]`;
    case 'dictionary':
      return `Record<string, ${formatPythonDataType(type.value)}>`;
    case 'object': {
      const fields = type.fields.map(field => `${field.name}: ${formatPythonDataType(field.type)}`);
      return `{${fields.join('; ')}}`;
    }
  }
}

/*
 * Helpers.
 */

function parseGeneric(
  name: string,
  args: readonly string[],
  readNamed: NamedPythonTypeReader | undefined
): PythonDataType | undefined {
  switch (name) {
    case 'Literal': {
      const members = args.map(parseLiteral);
      return members.every(member => member !== undefined) ? makeUnion(members) : undefined;
    }
    case 'Union':
      return args.length > 1 ? parseUnion(args, readNamed) : undefined;
    case 'Optional': {
      const inner = args.length === 1 ? parsePythonDataType(args[0] ?? '', readNamed) : undefined;
      return inner === undefined ? undefined : makeUnion([inner, NONE]);
    }
    default:
      return parseContainer(name, args, readNamed);
  }
}

function parseContainer(
  name: string,
  args: readonly string[],
  readNamed: NamedPythonTypeReader | undefined
): PythonDataType | undefined {
  switch (name) {
    case 'tuple':
      return parseTuple(args, readNamed);
    case 'list': {
      const element = args.length === 1 ? parsePythonDataType(args[0] ?? '', readNamed) : undefined;
      return element === undefined ? undefined : {kind: 'array', element};
    }
    case 'dict':
      return parseDictionary(args, readNamed);
    default:
      return undefined;
  }
}

function parseLiteral(value: string): PythonDataType | undefined {
  if (STRING_LITERAL_PATTERN.test(value)) {
    return STRING;
  }
  if (INTEGER_LITERAL_PATTERN.test(value)) {
    const integer = BigInt(value);
    return integer >= MIN_SAFE_INTEGER && integer <= MAX_SAFE_INTEGER ? NUMBER : BIGINT;
  }
  if (value === 'True' || value === 'False') {
    return BOOLEAN;
  }
  return value === 'None' ? NONE : undefined;
}

function parseTuple(
  args: readonly string[],
  readNamed: NamedPythonTypeReader | undefined
): PythonDataType | undefined {
  if (args.length === 1 && args[0] === '()') {
    return {kind: 'tuple', elements: []};
  }
  if (args.length === 2 && args[1] === '...') {
    const element = parsePythonDataType(args[0] ?? '', readNamed);
    return element === undefined ? undefined : {kind: 'array', element};
  }
  const elements = args.map(arg => parsePythonDataType(arg, readNamed));
  return elements.every(element => element !== undefined) ? {kind: 'tuple', elements} : undefined;
}

function parseDictionary(
  args: readonly string[],
  readNamed: NamedPythonTypeReader | undefined
): PythonDataType | undefined {
  if (args.length !== 2) {
    return undefined;
  }
  const key = parsePythonDataType(args[0] ?? '');
  const value = parsePythonDataType(args[1] ?? '', readNamed);
  if (key === undefined || value === undefined || !checkIsObjectKey(key)) {
    return undefined;
  }
  return {kind: 'dictionary', key, value};
}

function checkIsObjectKey(type: PythonDataType): boolean {
  if (type.kind === 'union') {
    return type.members.every(checkIsObjectKey);
  }
  return type.kind === 'scalar' && ['string', 'number', 'bigint', 'boolean'].includes(type.typescript);
}

function parseUnion(
  parts: readonly string[],
  readNamed: NamedPythonTypeReader | undefined
): PythonDataType | undefined {
  const members = parts.map(part => parsePythonDataType(part, readNamed));
  return members.every(member => member !== undefined) ? makeUnion(members) : undefined;
}

function makeUnion(members: readonly PythonDataType[]): PythonDataType {
  const unique = new Set<PythonDataType>();
  for (const member of members) {
    if (member.kind === 'union') {
      for (const inner of member.members) {
        unique.add(inner);
      }
    } else {
      unique.add(member);
    }
  }
  const normalized = [...unique];
  const only = normalized[0];
  return normalized.length === 1 && only !== undefined ? only : {kind: 'union', members: normalized};
}

/** @sideEffect Adds each distinct TypeScript member to `members`. */
function collectUnionMembers(type: PythonDataType, members: Set<string>): void {
  if (type.kind !== 'union') {
    members.add(formatPythonDataType(type));
    return;
  }
  for (const member of type.members) {
    collectUnionMembers(member, members);
  }
}

/** Splits type syntax outside nested delimiters and quoted tokens without copying the input. */
function splitTopLevel(text: string, separator: string): readonly string[] | undefined {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (QUOTES.includes(character)) {
      const end = findQuotedEnd(text, index);
      if (end === undefined) {
        return undefined;
      }
      index = end;
      continue;
    }
    const delta = BRACKET_DELTAS.get(character);
    if (delta !== undefined) {
      depth += delta;
      if (depth < 0) {
        return undefined;
      }
    } else if (character === separator && depth === 0) {
      parts.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (depth !== 0) {
    return undefined;
  }
  parts.push(text.slice(start).trim());
  return parts;
}

function findQuotedEnd(text: string, start: number): number | undefined {
  const quote = text[start];
  for (let index = start + 1; index < text.length; index += 1) {
    if (text[index] === '\\') {
      index += 1;
    } else if (text[index] === quote) {
      return index;
    }
  }
  return undefined;
}
