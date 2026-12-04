import {markCapability, readCapability} from '#/sandbox/lua/value-codec.js';
import {attachTableColumns, readTableColumns} from '#/sandbox/tableColumns.ts';

/** Copies supported containers while retaining capability tags and object identity. */
export function projectLuaValue(
  root: unknown,
  project: (value: object, visit: (value: unknown) => unknown) => {value: unknown} | undefined
): unknown {
  const seen = new WeakMap<object, unknown>();
  function visit(part: unknown): unknown {
    if (part === null || typeof part !== 'object') {
      return part;
    }
    if (seen.has(part)) {
      return seen.get(part);
    }
    const projected = project(part, visit);
    if (projected !== undefined) {
      seen.set(part, projected.value);
      return projected.value;
    }
    return copyContainer(part);
  }
  function copyContainer(part: object): unknown {
    if (Array.isArray(part)) {
      return copyArray(part);
    }
    if (part instanceof Map) {
      const result = new Map<unknown, unknown>();
      seen.set(part, result);
      for (const [key, value] of part) {
        result.set(key, visit(value));
      }
      return result;
    }
    if (part instanceof Set) {
      const result = new Set<unknown>();
      seen.set(part, result);
      for (const value of part) {
        result.add(visit(value));
      }
      return result;
    }
    return copyRecord(part);
  }
  function copyArray(part: unknown[]): unknown[] {
    const result: unknown[] = Array(part.length);
    seen.set(part, result);
    for (const [index, value] of part.entries()) {
      if (index in part) {
        result[index] = visit(value);
      }
    }
    const columns = readTableColumns(part);
    if (columns !== undefined) {
      attachTableColumns(result, columns);
    }
    copyArrayProperties(part, result, columns !== undefined);
    return result;
  }
  function copyArrayProperties(part: unknown[], result: unknown[], hasColumns: boolean): void {
    for (const key of Reflect.ownKeys(part)) {
      if (key === 'length' || (hasColumns && (key === 'columnTypes' || key === 'columns'))) {
        continue;
      }
      if (typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key) && Number(key) < part.length) {
        continue;
      }
      Object.defineProperty(result, key, Object.getOwnPropertyDescriptor(part, key)!);
    }
  }
  function copyRecord(part: object): object {
    if (Object.getPrototypeOf(part) !== Object.prototype && Object.getPrototypeOf(part) !== null) {
      return part;
    }
    const result: Record<string, unknown> = {};
    seen.set(part, result);
    const capability = readCapability(part);
    if (capability !== undefined) {
      markCapability(result, capability);
    }
    for (const [key, value] of Object.entries(part)) {
      Object.defineProperty(result, key, {value: visit(value), enumerable: true, configurable: true});
    }
    return result;
  }
  return visit(root);
}
