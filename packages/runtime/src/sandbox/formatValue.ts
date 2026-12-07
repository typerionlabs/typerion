/*
 * Live values as text for the host, since functions, DOM nodes and class instances can't cross
 * `postMessage`.
 */

import {isCalendarDate, isClockTime} from '@typerionlabs/format/temporal';

import {describeOwnedDataError} from '#/sandbox/ownedData.ts';

/*
 * Constants.
 */

const MAX_DEPTH = 2;

const MAX_ENTRIES = 20;

const MAX_PREVIEW_LENGTH = 120;

const IDENTIFIER_PATTERN = /^[A-Za-z_$][\w$]*$/;

/*
 * Helpers.
 */

/** Each level reads only the entries it shows, so a huge array costs little. */
export function formatPreview(value: unknown): string {
  return clampPreview(inspect(value, 0, new Set()));
}

/** Text held to one short line, ending in an ellipsis when cut. */
export function clampPreview(text: string): string {
  return text.length > MAX_PREVIEW_LENGTH ? `${text.slice(0, MAX_PREVIEW_LENGTH - 1)}…` : text;
}

export function formatLogArgument(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value instanceof Error) {
    return value.stack ?? `${value.name}: ${value.message}`;
  }
  return inspect(value, 0, new Set());
}

/** The stack keeps the cells' own frames and drops the runtime's, which only Typerion wrote. */
export function formatError(error: unknown, cellNameByModuleUrl: ReadonlyMap<string, string>): string {
  if (!isError(error)) {
    return `Thrown: ${inspect(error, 0, new Set())}`;
  }
  // Chromium's stack starts with the error's name and message, and Firefox's and WebKit's are the frames
  // alone, so the message goes first wherever the stack lacks it.
  const originalHeading = `${error.name}: ${error.message}`;
  const heading = `${error.name}: ${describeOwnedDataError(error)}`;
  const stack = error.stack ?? '';
  const frames = (stack.startsWith(originalHeading) ? stack.slice(originalHeading.length) : stack)
    .split('\n')
    .map(line => nameCellFrame(line, cellNameByModuleUrl))
    .filter(line => line.trim() !== '' && !checkIsRuntimeFrame(line));
  return [heading, ...frames].join('\n');
}

/** A view's error has the same native brand but different constructors. Avoid authored tag getters. */
function isError(value: unknown): value is Error {
  return (
    value instanceof Error ||
    (typeof value === 'object' &&
      value !== null &&
      !(Symbol.toStringTag in value) &&
      Object.prototype.toString.call(value) === '[object Error]')
  );
}

function nameCellFrame(line: string, cellNameByModuleUrl: ReadonlyMap<string, string>): string {
  for (const [moduleUrl, cellName] of cellNameByModuleUrl) {
    if (line.includes(moduleUrl)) {
      return line.replace(moduleUrl, `cell:${cellName}`);
    }
  }
  return line;
}

function checkIsRuntimeFrame(line: string): boolean {
  const {origin} = globalThis.location;
  return origin !== 'null' && line.includes(`${origin}/`);
}

function inspect(value: unknown, depth: number, seen: ReadonlySet<object>): string {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'bigint') {
    return `${value}n`;
  }
  if (typeof value === 'symbol') {
    return value.toString();
  }
  if (typeof value === 'function') {
    return formatFunction(value);
  }
  if (typeof value !== 'object' || value === null) {
    return String(value);
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  return inspectObject(value, depth, new Set([...seen, value]));
}

function inspectObject(value: object, depth: number, seen: ReadonlySet<object>): string {
  return formatWhole(value) ?? inspectCollection(value, depth, seen) ?? inspectRecord(value, depth, seen);
}

function formatWhole(value: object): string | undefined {
  if (isClockTime(value)) {
    return value.__typerionTime;
  }
  if (value instanceof Error) {
    return `${value.name}: ${value.message}`;
  }
  if (value instanceof Date) {
    return formatDate(value);
  }
  if (value instanceof RegExp) {
    return String(value);
  }
  if (value instanceof Promise) {
    return 'Promise {…}';
  }
  if (value instanceof Node) {
    return value instanceof Element ? `<${value.tagName.toLowerCase()}>` : `[${value.nodeName}]`;
  }
  return undefined;
}

function formatDate(value: Date): string {
  if (Number.isNaN(value.getTime())) {
    return 'Invalid Date';
  }
  const iso = value.toISOString();
  return isCalendarDate(value) ? iso.slice(0, 10) : iso;
}

function inspectCollection(value: object, depth: number, seen: ReadonlySet<object>): string | undefined {
  const collection = describeCollection(value);
  if (collection === undefined) {
    return undefined;
  }
  if (depth >= MAX_DEPTH) {
    return collection.summary;
  }
  const inspectItem = (item: unknown): string => inspect(item, depth + 1, seen);
  const shown = takeFirst(collection.items, MAX_ENTRIES).map(item => {
    if (collection.shape === 'items') {
      return inspectItem(item);
    }
    const [key, entry] = item as readonly [unknown, unknown];
    return `${inspectItem(key)} => ${inspectItem(entry)}`;
  });
  return `${collection.open}${formatEntries(shown, collection.size)}${collection.close}`;
}

function describeCollection(value: object):
  | {
      readonly summary: string;
      readonly open: string;
      readonly close: string;
      readonly size: number;
      readonly items: Iterable<unknown>;
      readonly shape: 'items' | 'pairs';
    }
  | undefined {
  if (Array.isArray(value)) {
    const summary = `[Array(${value.length})]`;
    return {summary, open: '[', close: ']', size: value.length, items: value, shape: 'items'};
  }
  if (value instanceof Map) {
    const summary = `Map(${value.size})`;
    return {summary, open: `${summary} {`, close: '}', size: value.size, items: value, shape: 'pairs'};
  }
  if (value instanceof Set) {
    const summary = `Set(${value.size})`;
    return {summary, open: `${summary} {`, close: '}', size: value.size, items: value, shape: 'items'};
  }
  return undefined;
}

function inspectRecord(value: object, depth: number, seen: ReadonlySet<object>): string {
  const label = computeObjectLabel(value);
  if (depth >= MAX_DEPTH) {
    return `[${label === '' ? 'Object' : label}]`;
  }
  const {keys, total} = readShownKeys(value);
  const shown = keys.map(
    key => `${formatKey(key)}: ${inspect((value as Record<string, unknown>)[key], depth + 1, seen)}`
  );
  const body = total === 0 ? '{}' : `{${formatEntries(shown, total)}}`;
  return label === '' ? body : `${label} ${body}`;
}

/**
 * A typed array's keys are its indices, so it names only those it shows: listing all of a large one's
 * keys takes WebKit tens of milliseconds.
 */
function readShownKeys(value: object): {readonly keys: readonly string[]; readonly total: number} {
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    const {length} = value as unknown as ArrayLike<unknown>;
    return {
      keys: Array.from({length: Math.min(length, MAX_ENTRIES)}, (_, index) => String(index)),
      total: length
    };
  }
  const keys = Object.keys(value);
  return {keys: keys.slice(0, MAX_ENTRIES), total: keys.length};
}

/** Reads no further than `count`, so a huge collection costs only what it shows. */
function takeFirst<T>(items: Iterable<T>, count: number): readonly T[] {
  const taken: T[] = [];
  for (const item of items) {
    if (taken.length === count) {
      break;
    }
    taken.push(item);
  }
  return taken;
}

function formatEntries(shown: readonly string[], total: number): string {
  const hiddenCount = total - shown.length;
  return hiddenCount > 0 ? `${shown.join(', ')}, … ${hiddenCount} more` : shown.join(', ');
}

function computeObjectLabel(value: object): string {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype === null) {
    return '[Object: null prototype]';
  }
  if (prototype === Object.prototype) {
    return '';
  }
  const constructorName: unknown = (value as {constructor?: {name?: unknown}}).constructor?.name;
  return typeof constructorName === 'string' ? constructorName : '';
}

function formatKey(key: string): string {
  return IDENTIFIER_PATTERN.test(key) ? key : JSON.stringify(key);
}

function formatFunction(value: Function): string {
  const isClass = Function.prototype.toString.call(value).startsWith('class');
  const name = value.name === '' ? '(anonymous)' : value.name;
  return isClass ? `[class ${name}]` : `[Function ${name}]`;
}
