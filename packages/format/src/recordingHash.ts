import {TomlDate} from 'smol-toml';

import type {Notebook} from '#/types/notebook.ts';

/*
 * Constants.
 */

const RECORDED_SOURCE_HASH_DOMAIN = 'typerion/recorded-source/v1';
/** Image-capable recordings need a new fingerprint even when frame stylesheet bytes match. */
const RECORDED_FRAME_CSS_HASH_DOMAIN = 'typerion/recorded-frame-css/v2';
const SHA_256 = 'SHA-256';

/**
 * Includes every notebook field and the caller's named transitive dependency sources, not their
 * insertion order. These hashes fingerprint source bytes. They do not authenticate notebook code.
 * Identity starts at the parsed Notebook model. Precision or spelling discarded by its reader cannot
 * be recovered here, including TOML sub-millisecond date precision.
 * @throws When retained metadata contains cycles, accessors or unsupported object types.
 */
export async function computeRecordedSourceHash(
  notebook: Notebook,
  dependencySources: ReadonlyMap<string, string>
): Promise<string> {
  const dependencies = [...dependencySources].toSorted(([left], [right]) => compareNames(left, right));
  return computeHash([RECORDED_SOURCE_HASH_DOMAIN, notebook, dependencies]);
}

/** Fingerprints the exact frame stylesheet independently of the notebook source. */
export async function computeRecordedFrameCssHash(frameCss: string): Promise<string> {
  return computeHash([RECORDED_FRAME_CSS_HASH_DOMAIN, frameCss]);
}

/*
 * Helpers.
 */

async function computeHash(value: unknown): Promise<string> {
  const parts: string[] = [];
  appendValue(value, parts, new Set());
  const bytes = new TextEncoder().encode(parts.join(''));
  const digest = new Uint8Array(await crypto.subtle.digest(SHA_256, bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Private, tagged framing keeps undefined, dates and TOML's nonfinite numbers distinct. Quoted strings
 * preserve NULs and lone UTF-16 surrogates without normalizing authored names or source text.
 * @sideEffect Appends framing to `parts` and temporarily tracks objects in `ancestors`.
 */
function appendValue(value: unknown, parts: string[], ancestors: Set<object>): void {
  if (value === null) {
    parts.push('null');
    return;
  }
  switch (typeof value) {
    case 'undefined':
      parts.push('undefined');
      return;
    case 'string':
      parts.push(JSON.stringify(value));
      return;
    case 'boolean':
      parts.push(String(value));
      return;
    case 'number':
      parts.push('number:', Object.is(value, -0) ? '-0' : String(value), ',');
      return;
    case 'object':
      break;
    default:
      throw new TypeError(`Recorded source cannot hash a ${typeof value} value.`);
  }
  if (ancestors.has(value)) {
    throw new TypeError('Recorded source cannot hash cyclic metadata.');
  }
  ancestors.add(value);
  try {
    appendObject(value, parts, ancestors);
  } finally {
    ancestors.delete(value);
  }
}

/** @sideEffect Appends the object's framing to `parts`. */
function appendObject(value: object, parts: string[], ancestors: Set<object>): void {
  if (value instanceof Date) {
    appendDate(value, parts);
    return;
  }
  if (Array.isArray(value)) {
    appendDenseArray(value, parts, ancestors);
    return;
  }
  appendPlainRecord(value, parts, ancestors);
}

/** @sideEffect Appends the date's ISO representation and epoch to `parts`. */
function appendDate(value: Date, parts: string[]): void {
  const epoch = Date.prototype.getTime.call(value);
  if (Reflect.ownKeys(value).length !== 0 || !Number.isFinite(epoch)) {
    throw new TypeError('Recorded source cannot hash invalid or decorated dates.');
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Date.prototype && prototype !== TomlDate.prototype) {
    throw new TypeError('Recorded source cannot hash unsupported Date subclasses.');
  }
  // TOML dates retain local date, time and offset information in their ISO representation.
  const iso =
    prototype === TomlDate.prototype
      ? TomlDate.prototype.toISOString.call(value)
      : Date.prototype.toISOString.call(value);
  parts.push('date:', JSON.stringify(iso), ':', String(epoch), ',');
}

/** @sideEffect Appends the array's ordered values and framing to `parts`. */
function appendDenseArray(value: unknown[], parts: string[], ancestors: Set<object>): void {
  if (
    Object.getPrototypeOf(value) !== Array.prototype ||
    Reflect.ownKeys(value).length !== value.length + 1
  ) {
    throw new TypeError('Recorded source cannot hash sparse, decorated or subclassed arrays.');
  }
  parts.push('[');
  for (let index = 0; index < value.length; index += 1) {
    appendValue(readOwnValue(value, String(index)), parts, ancestors);
    parts.push(',');
  }
  parts.push(']');
}

/** @sideEffect Appends the record's canonically ordered entries and framing to `parts`. */
function appendPlainRecord(value: object, parts: string[], ancestors: Set<object>): void {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError('Recorded source can hash only plain records, arrays and dates.');
  }
  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key !== 'string')) {
    throw new TypeError('Recorded source cannot hash symbol-keyed metadata.');
  }
  parts.push('{');
  for (const key of (keys as string[]).toSorted(compareNames)) {
    parts.push(JSON.stringify(key), ':');
    appendValue(readOwnValue(value, key), parts, ancestors);
    parts.push(',');
  }
  parts.push('}');
}

function readOwnValue(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) {
    throw new TypeError('Recorded source cannot hash sparse, nonenumerable or accessor properties.');
  }
  return descriptor.value;
}

function compareNames(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}
