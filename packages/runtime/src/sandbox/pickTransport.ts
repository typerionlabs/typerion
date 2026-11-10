import {checkIsReaderFileLeaf} from '#/sandbox/nativeLeaf.ts';
import {
  PICK_PREFLIGHT_WORK_LIMIT,
  parsePickData,
  readPickData,
  registerPickValue,
  revivePickData
} from '#/sandbox/pickValue.ts';
import type {PickData} from '#/sandbox/pickValue.ts';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';

export type PickReference = {readonly target: object; readonly data: PickData};
type RawPickReference = {readonly target: object; readonly data: unknown};

const capturedPicks = new WeakMap<object, PickData>();

function checkIsCloneLeaf(value: object): boolean {
  return (typeof FileList !== 'undefined' && value instanceof FileList) || checkIsReaderFileLeaf(value);
}

/** Builds a cloneable graph and records pick identities separately from authored properties. */
export function preparePickClone<Value>(value: Value): {value: Value; picks: PickReference[]} {
  const state = {needsCopy: false};
  walkGraph(
    value,
    part => {
      if (readTransportPick(part) !== undefined) {
        state.needsCopy = true;
      }
    },
    () => {
      state.needsCopy = true;
    }
  );
  if (!state.needsCopy) {
    return {value, picks: []};
  }
  const seen = new WeakMap<object, object>();
  const picks: PickReference[] = [];
  function copy(part: unknown): unknown {
    if (part === null || typeof part !== 'object') {
      return part;
    }
    const previous = seen.get(part);
    if (previous !== undefined) {
      return previous;
    }
    const pick = readTransportPick(part);
    if (pick !== undefined) {
      return copyPick(part, pick);
    }
    if (part instanceof Map) {
      return copyMap(part);
    }
    if (part instanceof Set) {
      return copySet(part);
    }
    if (checkIsCloneLeaf(part)) {
      return part;
    }
    return copyProperties(part);
  }
  function copyPick(part: object, pick: PickData): object {
    const target: {data?: unknown} = {};
    seen.set(part, target);
    target.data = copy(pick);
    picks.push({target, data: target.data as PickData});
    return target;
  }
  function copyMap(part: Map<unknown, unknown>): Map<unknown, unknown> {
    const result = new Map();
    seen.set(part, result);
    for (const [key, member] of Map.prototype.entries.call(part)) {
      result.set(copy(key), copy(member));
    }
    return result;
  }
  function copySet(part: Set<unknown>): Set<unknown> {
    const result = new Set();
    seen.set(part, result);
    for (const member of Set.prototype.values.call(part)) {
      result.add(copy(member));
    }
    return result;
  }
  function copyProperties(part: object): object {
    const result: Record<string, unknown> | unknown[] = Array.isArray(part) ? [] : {};
    seen.set(part, result);
    for (const key of Object.keys(part)) {
      const descriptor = Object.getOwnPropertyDescriptor(part, key);
      if (descriptor === undefined || !descriptor.enumerable) {
        continue;
      }
      const member = 'value' in descriptor ? descriptor.value : descriptor.get?.call(part);
      Object.defineProperty(result, key, {
        value: copy(member),
        enumerable: true,
        writable: true,
        configurable: true
      });
    }
    if (Array.isArray(part) && Array.isArray(result)) {
      result.length = part.length;
      const columns = readTableColumns(part);
      if (columns !== undefined) {
        attachTableColumns(result, columns);
      }
    }
    return result;
  }
  return {value: copy(value) as Value, picks};
}

/** Registers only identities named by the private sidecar, never object lookalikes. */
export function registerPickReferences(picks: readonly PickReference[]): void {
  for (const {target, data} of parseReferences(picks)) {
    capturedPicks.set(target, data);
  }
}

export function readTransportPick(value: unknown): PickData | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  return readPickData(value) ?? capturedPicks.get(value);
}

export function collectPickReferences(value: unknown): PickReference[] {
  const picks: PickReference[] = [];
  walkGraph(value, part => {
    const data = readPickData(part) ?? capturedPicks.get(part);
    if (data !== undefined) {
      picks.push({target: part, data});
    }
  });
  return picks;
}

function walkGraph(value: unknown, visit: (part: object) => void, visitAccessor?: () => void): void {
  const seen = new WeakSet<object>();
  function walk(part: unknown): void {
    if (typeof part !== 'object' || part === null || seen.has(part)) {
      return;
    }
    seen.add(part);
    visit(part);
    walkChildren(part);
  }
  function walkChildren(part: object): void {
    if (part instanceof Map) {
      for (const [key, member] of Map.prototype.entries.call(part)) {
        walk(key);
        walk(member);
      }
      return;
    }
    if (part instanceof Set) {
      for (const member of Set.prototype.values.call(part)) {
        walk(member);
      }
      return;
    }
    if (checkIsReaderFileLeaf(part)) {
      return;
    }
    walkProperties(part);
  }
  function walkProperties(part: object): void {
    for (const key of Object.keys(part)) {
      const descriptor = Object.getOwnPropertyDescriptor(part, key);
      if (!descriptor?.enumerable) {
        continue;
      }
      if ('value' in descriptor) {
        walk(descriptor.value);
      } else {
        visitAccessor?.();
      }
    }
  }
  walk(value);
}

function parseReferences(picks: readonly RawPickReference[]): PickReference[] {
  const targets = new WeakSet<object>();
  for (const {target} of picks) {
    if (typeof target !== 'object' || target === null || targets.has(target)) {
      throw new TypeError('Invalid chart pick reference.');
    }
    targets.add(target);
  }
  const budget = {remaining: PICK_PREFLIGHT_WORK_LIMIT};
  const cache = new WeakMap<object, {data: PickData; cost: number}>();
  return picks.map(({target, data: raw}) => {
    if (typeof raw !== 'object' || raw === null) {
      throw new TypeError('Invalid chart pick transport.');
    }
    const cached = cache.get(raw);
    if (cached !== undefined) {
      budget.remaining -= cached.cost;
      if (budget.remaining < 0) {
        throw new TypeError('Invalid chart pick transport.');
      }
      return {target, data: cached.data};
    }
    const before = budget.remaining;
    const data = parsePickData(raw, budget);
    if (data === undefined) {
      throw new TypeError('Invalid chart pick transport.');
    }
    cache.set(raw, {data, cost: before - budget.remaining});
    return {target, data};
  });
}

export function makeTransportPick(value: unknown): object {
  const data = parsePickData(normalizeNativePick(value));
  if (data === undefined) {
    throw new TypeError('Invalid chart pick transport.');
  }
  const target = {data};
  capturedPicks.set(target, data);
  return target;
}

function normalizeNativePick(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const fields = readNativePickFields(value);
  if (fields === undefined) {
    return value;
  }
  switch (fields.kind?.value) {
    case 'axis':
      return fields.axis?.value === null ? {...value, axis: undefined} : value;
    case 'xy':
      return normalizeNativeXY(value, fields);
    default:
      return value;
  }
}

function normalizeNativeXY(value: object, fields: PropertyDescriptorMap): unknown {
  return {...value, x: normalizeNativePick(fields.x?.value), y: normalizeNativePick(fields.y?.value)};
}

function readNativePickFields(value: object): PropertyDescriptorMap | undefined {
  const fields = Object.getOwnPropertyDescriptors(value);
  return Object.values(fields).some(field => !('value' in field)) ? undefined : fields;
}

function revivePickReferences(picks: readonly RawPickReference[]): void {
  for (const {target, data} of parseReferences(picks)) {
    capturedPicks.set(target, data);
    Reflect.deleteProperty(target, 'data');
    Object.assign(target, revivePickData(data));
    registerPickValue(target, data);
  }
}

export function restorePickReply(value: unknown): unknown {
  if (
    typeof value !== 'object' ||
    value === null ||
    !Object.hasOwn(value, 'reply') ||
    !Object.hasOwn(value, 'picks')
  ) {
    return value;
  }
  const fields = Object.getOwnPropertyDescriptors(value);
  if (
    Object.keys(fields).length !== 2 ||
    !('value' in fields.reply) ||
    !('value' in fields.picks) ||
    !Array.isArray(fields.picks.value) ||
    fields.picks.value.length > 4 * 1024 * 1024
  ) {
    throw new TypeError('Invalid chart pick reply.');
  }
  const reachable = new WeakSet<object>();
  walkGraph(fields.reply.value, part => reachable.add(part));
  const picks: RawPickReference[] = fields.picks.value.map((entry: unknown) =>
    readReplyReference(entry, reachable)
  );
  revivePickReferences(picks);
  return fields.reply.value;
}

function readReplyReference(entry: unknown, reachable: WeakSet<object>): RawPickReference {
  if (typeof entry !== 'object' || entry === null) {
    throw new TypeError('Invalid chart pick reference.');
  }
  const {target, data} = readReferenceFields(entry);
  if (typeof target !== 'object' || target === null || !reachable.has(target)) {
    throw new TypeError('Invalid chart pick reference.');
  }
  checkReplyTarget(target, data);
  return {target, data};
}

function readReferenceFields(entry: object): {target: unknown; data: unknown} {
  const descriptors = Object.getOwnPropertyDescriptors(entry);
  if (
    Object.keys(descriptors).length !== 2 ||
    !descriptors.target ||
    !descriptors.data ||
    !('value' in descriptors.target) ||
    !('value' in descriptors.data)
  ) {
    throw new TypeError('Invalid chart pick reference.');
  }
  return {target: descriptors.target.value, data: descriptors.data.value};
}

function checkReplyTarget(target: object, data: unknown): void {
  const descriptor = Object.getOwnPropertyDescriptor(target, 'data');
  if (
    descriptor === undefined ||
    !('value' in descriptor) ||
    descriptor.value !== data ||
    Object.keys(target).length !== 1
  ) {
    throw new TypeError('Invalid chart pick reference.');
  }
}
