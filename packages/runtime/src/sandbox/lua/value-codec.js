import {isCalendarDate, markCalendarDate} from '@typerionlabs/format/temporal';

import {checkTableColumnNames} from '#/sandbox/tableColumns.ts';

/*
 * Constants.
 */

const utf8 = new TextEncoder();
const text = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
const MIN_INT = -(1n << 63n);
const MAX_INT = (1n << 63n) - 1n;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const capabilities = new WeakMap();

/*
 * Helpers.
 */

/** @sideEffect Registers private capability metadata for `value`. */
export function markCapability(value, kind) {
  capabilities.set(value, kind);
  return value;
}

/** @sideEffect Reads private capability metadata for `value`. */
export function readCapability(value) {
  return capabilities.get(value);
}

/** Preserves values through the Lua wire without wasmoon coercion. */
export function encode(value) {
  const holding = new Set();
  function encBigInt(v, path) {
    if (v < MIN_INT || v > MAX_INT) {
      throw new RangeError(
        path + ': Integer outside Lua signed 64-bit range: ' + v + '; pass decimal text instead'
      );
    }
    return 'i' + v + ';';
  }
  function encNumber(v) {
    if (Number.isSafeInteger(v) && !Object.is(v, -0)) {
      return 'i' + v + ';';
    }
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setFloat64(0, v);
    return 'd' + encodeHex(bytes);
  }
  function encString(v, path) {
    const bytes = utf8.encode(v);
    if (text.decode(bytes) !== v) {
      throw new TypeError(
        path + ': Value text contains an unpaired UTF-16 surrogate; pass Uint8Array binary instead'
      );
    }
    return writeSizedValue('s', bytes);
  }
  function enc(v, depth, path, plain = false) {
    if (depth > 100) {
      throw new TypeError(path + ': Value nesting exceeds 100; flatten the data');
    }
    if (v === null || v === undefined) {
      return 'n';
    }
    return encPrimitive(v, depth, path, plain);
  }
  function encPrimitive(v, depth, path, plain) {
    if (typeof v === 'boolean') {
      return v ? 't' : 'f';
    }
    return encNumeric(v, depth, path, plain);
  }
  function encNumeric(v, depth, path, plain) {
    if (typeof v === 'bigint') {
      return encBigInt(v, path);
    }
    if (typeof v === 'number') {
      return encNumber(v);
    }
    return encRemaining(v, depth, path, plain);
  }
  function encRemaining(v, depth, path, plain) {
    if (typeof v === 'string') {
      return encString(v, path);
    }
    if (typeof v !== 'object') {
      throw new TypeError(
        path + ': Value cannot cross languages: ' + typeof v + '; export plain data instead'
      );
    }
    return encSpecial(v, depth, path, plain);
  }
  function encSpecial(v, depth, path, plain) {
    const capability = capabilities.get(v);
    if (!plain && capability !== undefined) {
      return (capability === 'pick' ? 'p' : 'q') + enc(v, depth + 1, path, true);
    }
    return encBuiltIn(v, depth, path);
  }
  function encBuiltIn(v, depth, path) {
    if (v instanceof Date) {
      if (Number.isNaN(v.getTime())) {
        return 'n';
      }
      return (isCalendarDate(v) ? 'c' : 'z') + enc(v.getTime(), depth + 1, path);
    }
    if (v instanceof Uint8Array) {
      return writeSizedValue('b', v);
    }
    return encHeld(v, depth, path);
  }
  function encHeld(v, depth, path) {
    if (holding.has(v)) {
      throw new TypeError(path + ': Value cannot cross languages: cyclic object; export an acyclic snapshot');
    }
    holding.add(v);
    try {
      return encObject(v, depth, path);
    } finally {
      holding.delete(v);
    }
  }
  function encArray(v, depth, path) {
    validateArray(v, path);
    const rows =
      'a' +
      v.length +
      ':' +
      Array.from({length: v.length}, (_, i) => enc(v[i], depth + 1, path + '[' + i + ']')).join('');
    return Object.hasOwn(v, 'columnTypes')
      ? 'r' + rows + enc(v.columnTypes, depth + 1, path + '.columnTypes')
      : rows;
  }
  function validateArray(v, path) {
    for (const key of Reflect.ownKeys(v)) {
      if (key === 'length' || key === 'columnTypes') {
        continue;
      }
      validateArrayKey(v, key, path);
    }
  }
  function validateArrayKey(v, key, path) {
    if (typeof key !== 'string' || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= v.length) {
      throw new TypeError(
        path + ': Array has a non-index property ' + String(key) + '; move it into a record'
      );
    }
  }
  function encObject(v, depth, path) {
    if (Array.isArray(v)) {
      return encArray(v, depth, path);
    }
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) {
      return enc(Array.from(v), depth + 1, path);
    }
    return encCollection(v, depth, path);
  }
  function encCollection(v, depth, path) {
    if (v instanceof Set) {
      return enc(Array.from(v), depth + 1, path);
    }
    if (v instanceof Map) {
      return encMap(v, depth, path);
    }
    return encRecord(v, depth, path);
  }
  function encMap(v, depth, path) {
    const entries = Array.from(v, ([k, x]) => [String(k), x]);
    const keys = new Set(entries.map(([k]) => k));
    if (keys.size !== entries.length) {
      throw new TypeError(path + ': Map keys collide when converted to text; use unique text keys');
    }
    return enc(Object.fromEntries(entries), depth + 1, path);
  }
  function encRecord(v, depth, path) {
    if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) {
      throw new TypeError(
        path + ': Value cannot cross languages: ' + v.constructor?.name + '; export plain data instead'
      );
    }
    const entries = Object.entries(v);
    return (
      'o' +
      entries.length +
      ':' +
      entries
        .map(([k, x]) => enc(k, depth + 1, path) + enc(x, depth + 1, path + '[' + JSON.stringify(k) + ']'))
        .join('')
    );
  }
  return enc(value, 0, '$');
}

/**
 * Reads a wire: a host call's ASCII text, or the bytes a run's result holds, whose upper-case `S` and `B`
 * values carry their own bytes rather than hex.
 */
export function decode(wire) {
  const bytes = typeof wire === 'string' ? utf8.encode(wire) : wire;
  const cursor = {position: 0};
  const take = n => {
    if (cursor.position + n > bytes.length) {
      throw new Error('Truncated Value wire');
    }
    const s = bytes.subarray(cursor.position, cursor.position + n);
    cursor.position += n;
    return s;
  };
  const count = delimiter => {
    const end = bytes.indexOf(delimiter.charCodeAt(0), cursor.position);
    if (end < 0) {
      throw new Error('Invalid Value wire');
    }
    const s = readAsciiBytes(bytes.subarray(cursor.position, end));
    cursor.position = end + 1;
    return s;
  };
  function dec(depth) {
    if (depth > 100) {
      throw new TypeError('Value nesting exceeds 100');
    }
    return decTag(readAsciiBytes(take(1)), depth);
  }
  function decTag(tag, depth) {
    if (tag === 'p' || tag === 'q') {
      return decCapability(tag, depth);
    }
    if (tag === 'z') {
      return new Date(Number(dec(depth + 1)));
    }
    if (tag === 'c') {
      return markCalendarDate(new Date(Number(dec(depth + 1))));
    }
    return decSequence(tag, depth);
  }
  function decSequence(tag, depth) {
    if (tag === 'r') {
      return decRows(depth);
    }
    if (tag === 'a') {
      return Array.from({length: Number(count(':'))}, () => dec(depth + 1));
    }
    if (tag === 'o') {
      return decRecord(depth);
    }
    return decScalar(tag);
  }
  function decRows(depth) {
    const rows = dec(depth + 1);
    rows.columnTypes = dec(depth + 1);
    if (!Array.isArray(rows.columnTypes)) {
      return rows;
    }
    checkTableColumnNames(rows.columnTypes.map(column => column.name));
    for (const row of rows) {
      restoreMissingColumns(row, rows.columnTypes);
    }
    return rows;
  }
  function decScalar(tag) {
    if (tag === 'n') {
      return null;
    }
    if (tag === 't') {
      return true;
    }
    if (tag === 'f') {
      return false;
    }
    return decNumberOrBytes(tag);
  }
  function decNumberOrBytes(tag) {
    if (tag === 'i') {
      return decInteger();
    }
    if (tag === 'd') {
      const bytes = decodeHex(take(16));
      return new DataView(bytes.buffer).getFloat64(0);
    }
    return decBytes(tag);
  }
  function decInteger() {
    const n = BigInt(count(';'));
    return n >= -MAX_SAFE && n <= MAX_SAFE ? Number(n) : n;
  }
  function decBytes(tag) {
    if (tag === 's' || tag === 'b') {
      return decSized(tag, decodeHex(take(Number(count(':')) * 2)));
    }
    if (tag === 'S' || tag === 'B') {
      // A copy, so the value holds only its own bytes and not the whole wire.
      return decSized(tag.toLowerCase(), take(Number(count(':'))).slice());
    }
    throw new Error('Invalid Value wire tag: ' + tag);
  }
  function decSized(tag, payload) {
    return tag === 'b' ? payload : text.decode(payload);
  }
  function decCapability(tag, depth) {
    const value = dec(depth + 1);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('Invalid capability transport');
    }
    return markCapability(value, capabilityKind(tag));
  }
  function capabilityKind(tag) {
    return tag === 'p' ? 'pick' : 'file';
  }
  function decRecord(depth) {
    return Object.fromEntries(
      Array.from({length: Number(count(':'))}, () => {
        const k = dec(depth + 1);
        if (typeof k !== 'string') {
          throw new TypeError('Value record key is not UTF-8 text');
        }
        return [k, dec(depth + 1)];
      })
    );
  }
  const result = dec(0);
  if (cursor.position !== bytes.length) {
    throw new Error('Trailing Value wire');
  }
  return result;
}

/** @sideEffect Writes the Lua global `name`. */
export function setAscii(lua, name, value) {
  const m = lua.global.lua.module;
  const bytes = utf8.encode(value);
  if (bytes.some(b => b > 127)) {
    throw new Error('Non-ASCII codec transport');
  }
  const pointer = m._malloc(bytes.length || 1);
  try {
    m.HEAPU8.set(bytes, pointer);
    m._lua_pushlstring(lua.global.address, pointer, bytes.length);
    lua.global.lua.lua_setglobal(lua.global.address, name);
  } finally {
    m._free(pointer);
  }
}

/** @sideEffect Executes `source` inside the Lua interpreter. */
export function runEncoded(lua, source, name = '@typerion-run.lua') {
  const base = lua.global.getTop();
  const thread = lua.global.newThread();
  try {
    thread.loadString(source, name);
    const status = thread.resume(0);
    if (status.result !== 0) {
      thread.lua.luaL_traceback(thread.address, thread.address, null, 1);
      const message = readText(thread, -2);
      const frames = readText(thread, -1)
        .split('\n')
        .filter(line => /^\s+(?:cell|rock)\..*\.lua:\d+:/.test(line));
      if (frames.length === 0) {
        throw new Error(message);
      }
      throw new Error(message + '\nstack traceback:\n' + frames.join('\n'));
    }
    if (status.resultCount !== 1) {
      throw new Error('Codec chunk must return one wire string');
    }
    return readBytes(thread, -1);
  } finally {
    thread.close();
    lua.global.setTop(base);
  }
}

function encodeHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Hex digits as ASCII codes, two to a byte. */
function decodeHex(digits) {
  return Uint8Array.from({length: digits.length / 2}, (_, index) =>
    parseInt(readAsciiBytes(digits.subarray(index * 2, index * 2 + 2)), 16)
  );
}

function readAsciiBytes(bytes) {
  return String.fromCharCode(...bytes);
}

function writeSizedValue(tag, bytes) {
  return tag + bytes.length + ':' + encodeHex(bytes);
}

/** @sideEffect Reads the Lua stack through its raw string API. */
function readText(thread, index) {
  return text.decode(readBytes(thread, index));
}

/** @sideEffect Copies a Lua string's bytes out of the engine's memory through its raw string API. */
function readBytes(thread, index) {
  const m = thread.lua.module;
  const length = m._malloc(4);
  try {
    const pointer = m._lua_tolstring(thread.address, index, length);
    const size = m.HEAPU32[length >>> 2];
    return m.HEAPU8.slice(pointer, pointer + size);
  } finally {
    m._free(length);
  }
}

/** @sideEffect Restores declared missing cells on an owned decoded record. */
function restoreMissingColumns(row, columns) {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    return;
  }
  for (const column of columns) {
    if (typeof column?.name === 'string' && !Object.hasOwn(row, column.name)) {
      Object.defineProperty(row, column.name, {
        value: null,
        enumerable: true,
        configurable: true,
        writable: true
      });
    }
  }
}
