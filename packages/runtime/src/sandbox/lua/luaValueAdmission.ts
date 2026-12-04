import {readTransportPick} from '#/sandbox/pickTransport.ts';
import {readTableColumns} from '#/sandbox/tableColumns.ts';

/** Checks properties structured cloning would discard before Lua's codec can inspect them. */
export function checkLuaValueProjection(value: unknown): void {
  const seen = new WeakSet<object>();
  function check(part: unknown, path: string): void {
    if (part === null || typeof part !== 'object') {
      return;
    }
    checkObject(part, path);
  }
  function checkObject(part: object, path: string): void {
    if (seen.has(part)) {
      return;
    }
    seen.add(part);
    if (checkContainer(part, path) || isTerminal(part)) {
      return;
    }
    checkRecord(part, path);
  }
  function checkContainer(part: object, path: string): boolean {
    if (Array.isArray(part)) {
      checkArray(part, path);
      return true;
    }
    if (part instanceof Map) {
      checkMap(part, path);
      return true;
    }
    if (part instanceof Set) {
      checkSet(part, path);
      return true;
    }
    return false;
  }
  function checkSet(part: Set<unknown>, path: string): void {
    for (const item of part) {
      check(item, path);
    }
  }
  function isTerminal(part: object): boolean {
    return (
      part instanceof Date || (typeof File !== 'undefined' && part instanceof File) || isBinaryOrPick(part)
    );
  }
  function isBinaryOrPick(part: object): boolean {
    return (ArrayBuffer.isView(part) && !(part instanceof DataView)) || readTransportPick(part) !== undefined;
  }
  function checkArray(part: unknown[], path: string): void {
    const columns = readTableColumns(part);
    checkArrayKeys(part, columns, path);
    for (const [index, item] of part.entries()) {
      check(item, `${path}[${index}]`);
    }
  }
  function checkArrayKeys(part: unknown[], columns: readonly unknown[] | undefined, path: string): void {
    for (const key of Reflect.ownKeys(part)) {
      if (isArrayMetadata(key, columns)) {
        continue;
      }
      if (!isArrayIndex(key, part.length)) {
        throw new TypeError(`${path}: Array has a non-index property ${String(key)}; move it into a record`);
      }
    }
  }
  function isArrayMetadata(key: PropertyKey, columns: readonly unknown[] | undefined): boolean {
    return key === 'length' || key === 'columnTypes' || (key === 'columns' && columns !== undefined);
  }
  function isArrayIndex(key: PropertyKey, length: number): boolean {
    return typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key) && Number(key) < length;
  }
  function checkMap(part: Map<unknown, unknown>, path: string): void {
    const keys = new Set<string>();
    for (const [key, item] of part) {
      const name = String(key);
      if (keys.has(name)) {
        throw new TypeError(`${path}: Map keys collide when converted to text; use unique text keys`);
      }
      keys.add(name);
      check(item, `${path}[${JSON.stringify(name)}]`);
    }
  }
  function checkRecord(part: object, path: string): void {
    if (Object.getPrototypeOf(part) !== Object.prototype && Object.getPrototypeOf(part) !== null) {
      const name = part.constructor?.name ?? 'object';
      throw new TypeError(`${path}: Value cannot cross languages: ${name}; export plain data instead`);
    }
    for (const key of Reflect.ownKeys(part)) {
      checkRecordProperty(part, key, path);
    }
  }
  function checkRecordProperty(part: object, key: PropertyKey, path: string): void {
    if (typeof key !== 'string') {
      throw new TypeError(
        `${path}: Record has a symbol key ${String(key)}; use text keys and export plain data`
      );
    }
    const descriptor = Object.getOwnPropertyDescriptor(part, key);
    if (descriptor !== undefined && !descriptor.enumerable) {
      throw new TypeError(
        `${path}: Record has a non-enumerable property ${JSON.stringify(key)}; export plain data instead`
      );
    }
    check(Reflect.get(part, key), `${path}[${JSON.stringify(key)}]`);
  }
  check(value, '$');
}
