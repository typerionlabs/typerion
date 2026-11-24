/*
 * Constants.
 */

const MAX_CONTAINERS = 100_000;
const MAX_PROPERTIES = 500_000;
const protectedData = new WeakSet<object>();
const plainPrototypes = new WeakSet<object>([Object.prototype, Array.prototype]);
const PLAIN_CONSTRUCTOR = /^function (?:Object|Array)\(\)\s*\{\s*\[native code\]\s*\}$/;

const OWNERSHIP_MESSAGE = 'Imported values belong to the cell that made them. Copy the value to change it.';
const LIMIT_MESSAGE =
  'This cell shares too much plain data to protect in one run (100,000 objects or arrays, or 500,000 properties). Share a smaller result.';

/*
 * Helpers.
 */

/**
 * Protects plain data properties without entering opaque objects or calling getters. A preflight
 * bounds the work before any object is frozen, so an oversized value is rejected rather than partly
 * protected. Previously protected graphs cost only an identity lookup.
 * @sideEffect Freezes plain objects and arrays in `values`.
 */
export function freezeOwnedData(values: readonly unknown[]): void {
  const pending = [...values];
  const containers = new Set<object>();
  const budget = {properties: 0};
  while (pending.length > 0) {
    const value = pending.pop();
    if (
      value === null ||
      typeof value !== 'object' ||
      protectedData.has(value) ||
      containers.has(value) ||
      !checkIsPlainData(value)
    ) {
      continue;
    }
    if (Array.isArray(value) && value.length > MAX_PROPERTIES) {
      throw new Error(LIMIT_MESSAGE);
    }
    const keys = Reflect.ownKeys(value);
    budget.properties += keys.length;
    if (containers.size >= MAX_CONTAINERS || budget.properties > MAX_PROPERTIES) {
      throw new Error(LIMIT_MESSAGE);
    }
    const descriptors = keys.map(key => Object.getOwnPropertyDescriptor(value, key));
    if (descriptors.some(descriptor => descriptor === undefined || !('value' in descriptor))) {
      continue;
    }
    containers.add(value);
    for (const descriptor of descriptors) {
      pending.push(descriptor!.value);
    }
  }
  for (const value of containers) {
    Object.freeze(value);
    protectedData.add(value);
  }
}

/** @sideEffect Freezes the values a module shares, never its exotic namespace. */
export function freezeCellExports(namespace: Readonly<Record<string, unknown>>): void {
  freezeOwnedData(Object.values(namespace));
}

/** Browser engines word failed frozen writes differently, but authors get the same rule and fix. */
export function describeOwnedDataError(error: Error): string {
  if (
    error.name === 'TypeError' &&
    /read.?only|not extensible|(?:Cannot|Unable to) (?:add|define|delete) property/i.test(error.message)
  ) {
    return `${error.message} ${OWNERSHIP_MESSAGE}`;
  }
  return error.message;
}

function checkIsPlainData(value: object): boolean {
  const prototype: object | null = Object.getPrototypeOf(value);
  if (prototype !== null && !plainPrototypes.has(prototype)) {
    // A view's ordinary data has a different realm's built-in prototypes, not a class's state.
    const constructor: unknown = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
    if (
      typeof constructor !== 'function' ||
      !PLAIN_CONSTRUCTOR.test(Function.prototype.toString.call(constructor)) ||
      constructor.prototype !== prototype
    ) {
      return false;
    }
    plainPrototypes.add(prototype);
  }
  return Object.getOwnPropertyDescriptor(value, Symbol.toStringTag)?.value !== 'Module';
}
