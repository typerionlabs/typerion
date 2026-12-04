/*
 * Constants.
 */

const MAX_CONTAINERS = 100_000;
const MAX_PROPERTIES = 500_000;
const OVERSIZED_DATA = Symbol('oversized data');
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
  const budget = {propertyCount: 0};
  while (pending.length > 0) {
    const value = pending.pop();
    if (value === null || typeof value !== 'object' || protectedData.has(value) || containers.has(value)) {
      continue;
    }
    const descriptors = readPlainDataDescriptors(value, budget);
    if (descriptors === undefined) {
      continue;
    }
    if (descriptors === OVERSIZED_DATA || containers.size >= MAX_CONTAINERS) {
      throw new Error(LIMIT_MESSAGE);
    }
    containers.add(value);
    for (const descriptor of descriptors) {
      pending.push(descriptor.value);
    }
  }
  for (const value of containers) {
    freezePlainData(value);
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
    /read.?only|non.writable|not extensible|(?:Cannot|Unable to) (?:add|define|delete) property/i.test(
      error.message
    )
  ) {
    return `${error.message} ${OWNERSHIP_MESSAGE}`;
  }
  return error.message;
}

/**
 * Rejecting reflection traps are opaque, like accessors.
 * @sideEffect Invokes authored reflection traps and counts inspected properties.
 */
function readPlainDataDescriptors(
  value: object,
  budget: {propertyCount: number}
): readonly PropertyDescriptor[] | typeof OVERSIZED_DATA | undefined {
  try {
    if (!checkIsPlainData(value)) {
      return undefined;
    }
    if (Array.isArray(value) && value.length > MAX_PROPERTIES) {
      return OVERSIZED_DATA;
    }
    const keys = Reflect.ownKeys(value);
    budget.propertyCount += keys.length;
    if (budget.propertyCount > MAX_PROPERTIES) {
      return OVERSIZED_DATA;
    }
    const descriptors: PropertyDescriptor[] = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !('value' in descriptor)) {
        return undefined;
      }
      descriptors.push(descriptor);
    }
    return descriptors;
  } catch {
    return undefined;
  }
}

/** @sideEffect Freezes plain data and remembers protected identities. */
function freezePlainData(value: object): void {
  try {
    Object.freeze(value);
    protectedData.add(value);
  } catch {
    // A rejecting Proxy stays outside the plain-data contract.
  }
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
