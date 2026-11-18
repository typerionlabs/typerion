/*
 * Walks a live value one level at a time for the value inspector. Paths are indices into each level's
 * children, so arrays, maps, sets and objects from every language walk the same way, and only what a
 * reader opens ever crosses to the page.
 */

import {clampPreview, formatPreview} from '#/sandbox/formatValue.ts';
import {checkIsSignal} from '#/sandbox/signals.ts';
import type {InspectedEntry, InspectedLevel} from '#/schemas/outputValues.ts';
import {MAX_INSPECTED_CHILDREN} from '#/schemas/outputValues.ts';

/*
 * Types.
 */

type Child = {readonly label: string; readonly value: unknown; readonly separator?: '=>'};

/** How a value's children are read: by index, so a huge array costs only the level shown. */
type ChildList = {
  readonly count: number;
  /** Reads children `start` up to `end`. Reading may run an author's getter, which may throw. */
  readonly read: (start: number, end: number) => readonly Child[];
};

type Resolved = {readonly outcome: 'found'; readonly value: unknown} | {readonly outcome: 'gone'};

/*
 * Constants.
 */

const NO_CHILDREN: ChildList = {count: 0, read: () => []};

/** Stands in for an entry whose read threw, previewed in words and never opened. */
const UNREADABLE = Symbol('unreadable');

/** What an entry says when reading it throws, as an author's getter or proxy may. */
export const UNREADABLE_PREVIEW = 'a value that throws as it is read';

/*
 * Functions.
 */

/**
 * Whether the inspector can open `value`, from its size or its first enumerable key, so a huge object
 * costs about what a small one does. Any value whose children can't be read is a leaf.
 */
export function checkIsExpandable(value: unknown): boolean {
  try {
    return checkHasChildren(value);
  } catch {
    return false;
  }
}

/**
 * The level at `path` below `root`: its first children, previewed, and how many it has. `gone` when the
 * path no longer leads anywhere, as after a run that changed the value's shape, and `unreadable` when
 * reading the level throws or its count is no count at all, as a proxy's may be.
 */
export function inspectLevel(root: unknown, path: readonly number[]): InspectedLevel {
  try {
    const resolved = resolvePath(root, path);
    if (resolved.outcome === 'gone') {
      return {outcome: 'gone'};
    }
    const children = listChildren(resolved.value);
    const shown = children.read(0, Math.min(children.count, MAX_INSPECTED_CHILDREN));
    return {outcome: 'children', entries: shown.map(describeChild), totalCount: children.count};
  } catch {
    return {outcome: 'unreadable'};
  }
}

/*
 * Helpers.
 */

function resolvePath(root: unknown, path: readonly number[]): Resolved {
  return path.reduce<Resolved>(
    (step, index) => (step.outcome === 'found' ? readChild(step.value, index) : step),
    {outcome: 'found', value: root}
  );
}

function readChild(value: unknown, index: number): Resolved {
  const children = listChildren(value);
  const [child] = index < children.count ? children.read(index, index + 1) : [];
  return child === undefined ? {outcome: 'gone'} : {outcome: 'found', value: child.value};
}

function describeChild({label, value, separator}: Child): InspectedEntry {
  const entry = {label: clampPreview(label), preview: describePreview(value)};
  const shaped = separator === undefined ? entry : {...entry, separator};
  return checkIsExpandable(value) ? {...shaped, isExpandable: true} : shaped;
}

function describePreview(value: unknown): string {
  if (value === UNREADABLE) {
    return UNREADABLE_PREVIEW;
  }
  try {
    return formatPreview(value);
  } catch {
    return UNREADABLE_PREVIEW;
  }
}

/** The cheap half of `listChildren`: a size, or the first own key, never the whole list of keys. */
function checkHasChildren(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || checkIsWhole(value)) {
    return false;
  }
  if (Array.isArray(value) || checkIsTypedArray(value)) {
    return readCount((value as ArrayLike<unknown>).length) > 0;
  }
  if (value instanceof Map || value instanceof Set) {
    return readCount(value.size) > 0;
  }
  return checkHasOwnKey(value);
}

/**
 * Reads only the first enumerable key, rather than listing them all as `Object.keys` would. `for…in`
 * lists an object's own keys before any it inherits, so when the first is inherited, none is its own,
 * and the walk stops there rather than going on up the prototype chain.
 */
function checkHasOwnKey(value: object): boolean {
  for (const key in value) {
    return Object.hasOwn(value, key);
  }
  return false;
}

/**
 * A value's children in a stable order. Values that read as one fact, such as dates, errors, functions,
 * promises, DOM nodes and signals, have none, so they show as leaves.
 * @throws When a count is no whole number, as a proxied length or a subclass's size may be.
 */
function listChildren(value: unknown): ChildList {
  if (typeof value !== 'object' || value === null || checkIsWhole(value)) {
    return NO_CHILDREN;
  }
  if (Array.isArray(value) || checkIsTypedArray(value)) {
    const items = value as ArrayLike<unknown>;
    return {count: readCount(items.length), read: (start, end) => readIndexed(items, start, end)};
  }
  if (value instanceof Map) {
    return {
      count: readCount(value.size),
      read: (start, end) =>
        takeRange(value, start, end).map(([key, item]: [unknown, unknown]) => ({
          label: describePreview(key),
          value: item,
          separator: '=>' as const
        }))
    };
  }
  if (value instanceof Set) {
    return {
      count: readCount(value.size),
      read: (start, end) =>
        takeRange(value, start, end).map((item, offset) => ({label: String(start + offset), value: item}))
    };
  }
  const keys = Object.keys(value);
  return {
    count: keys.length,
    read: (start, end) =>
      keys.slice(start, end).map(key => ({label: key, value: readEntry(() => Reflect.get(value, key))}))
  };
}

/** @throws When `count` isn't a whole number from zero, which no real collection reports. */
function readCount(count: unknown): number {
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
    throw new Error("The value's count is no whole number.");
  }
  return count;
}

function checkIsWhole(value: object): boolean {
  return (
    value instanceof Date ||
    value instanceof RegExp ||
    value instanceof Error ||
    value instanceof Promise ||
    value instanceof Node ||
    checkIsSignal(value)
  );
}

function checkIsTypedArray(value: object): boolean {
  return ArrayBuffer.isView(value) && !(value instanceof DataView);
}

function readIndexed(items: ArrayLike<unknown>, start: number, end: number): readonly Child[] {
  return Array.from({length: end - start}, (_, offset) => ({
    label: String(start + offset),
    value: readEntry(() => items[start + offset])
  }));
}

/**
 * Reads no further than `end`, so a huge map or set costs only the level shown. A loop, since an
 * iterator can't be sliced without reading what comes before.
 */
function takeRange<T>(items: Iterable<T>, start: number, end: number): T[] {
  const taken: T[] = [];
  let index = 0;
  for (const item of items) {
    if (index >= end) {
      break;
    }
    if (index >= start) {
      taken.push(item);
    }
    index += 1;
  }
  return taken;
}

/** An entry whose read throws still lists, saying so, so one bad entry never hides its siblings. */
function readEntry(read: () => unknown): unknown {
  try {
    return read();
  } catch {
    return UNREADABLE;
  }
}
