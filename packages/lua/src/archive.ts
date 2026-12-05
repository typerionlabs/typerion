import {gunzipSync, unzipSync} from 'fflate';

type TarCursor = {offset: number; path?: string; size?: number};

/*
 * Constants.
 */

const decoder = new TextDecoder();
const TAR_BLOCK_SIZE = 512;
const TAR_METADATA_TYPES: Readonly<Record<string, true>> = {g: true, x: true, L: true};

export function extractArchive(bytes: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  for (const [name, contents] of Object.entries(unzipFiles(bytes))) {
    const nested = readSourceArchive(name, contents);
    if (nested === undefined) {
      addFile(files, name, contents);
      continue;
    }
    for (const [path, data] of nested) {
      addFile(files, `${name}/${path}`, data);
    }
  }
  return files;
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', copy));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

/*
 * Helpers.
 */

function unzipFiles(bytes: Uint8Array): Record<string, Uint8Array> {
  const names = new Set<string>();
  return unzipSync(bytes, {
    filter(file) {
      if (file.name.endsWith('/')) {
        return false;
      }
      const path = safePath(file.name);
      if (names.has(path)) {
        throw new Error(`Duplicate LuaRocks archive path: ${path}`);
      }
      names.add(path);
      return true;
    }
  });
}

function readSourceArchive(
  name: string,
  contents: Uint8Array
): Iterable<readonly [string, Uint8Array]> | undefined {
  if (name.endsWith('.zip')) {
    return Object.entries(unzipFiles(contents));
  }
  if (name.endsWith('.tar')) {
    return tarFiles(contents);
  }
  if (name.endsWith('.tar.gz') || name.endsWith('.tgz')) {
    return tarFiles(gunzipSync(contents));
  }
  return undefined;
}

function safePath(path: string): string {
  const clean = path.startsWith('./') ? path.slice(2) : path;
  if (
    !clean ||
    clean.startsWith('/') ||
    clean.includes('\\') ||
    clean.split('/').some(part => part === '..' || part === '.')
  ) {
    throw new Error(`Unsafe LuaRocks archive path: ${path}`);
  }
  return clean;
}

function addFile(files: Map<string, Uint8Array>, name: string, bytes: Uint8Array): void {
  const path = safePath(name);
  if (files.has(path)) {
    throw new Error(`Duplicate LuaRocks archive path: ${path}`);
  }
  files.set(path, bytes);
}

function tarFiles(bytes: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const cursor: TarCursor = {offset: 0};
  while (cursor.offset + TAR_BLOCK_SIZE <= bytes.length) {
    const header = bytes.subarray(cursor.offset, cursor.offset + TAR_BLOCK_SIZE);
    if (header.every(byte => byte === 0)) {
      return files;
    }
    cursor.offset = readTarEntry(bytes, header, cursor, files);
  }
  throw new Error('Truncated LuaRocks tar archive.');
}

function readTarEntry(
  bytes: Uint8Array,
  header: Uint8Array,
  cursor: TarCursor,
  files: Map<string, Uint8Array>
): number {
  const offset = cursor.offset + TAR_BLOCK_SIZE;
  const {size: headerSize, type, path: headerPath} = readTarHeader(header);
  const isMetadata = TAR_METADATA_TYPES[type] === true;
  const size = isMetadata ? headerSize : (cursor.size ?? headerSize);
  if (offset + size > bytes.length) {
    throw new Error('Truncated LuaRocks tar archive.');
  }
  const next = offset + Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
  if (isMetadata) {
    readTarMetadata(type, bytes.subarray(offset, offset + size), cursor);
    return next;
  }
  const path = cursor.path ?? headerPath;
  delete cursor.path;
  delete cursor.size;
  if (type === '\0' || type === '0') {
    addFile(files, path, bytes.slice(offset, offset + size));
  } else if (type !== '5') {
    throw new Error(`Unsupported LuaRocks tar entry type ${type}.`);
  }
  return next;
}

function readTarHeader(header: Uint8Array): {size: number; type: string; path: string} {
  const readString = (start: number, end: number): string =>
    decoder.decode(header.subarray(start, end)).split('\0')[0]!;
  const sizeText = readString(124, 136).trim();
  if (!/^[0-7]*$/.test(sizeText)) {
    throw new Error('Unsupported LuaRocks tar file size.');
  }
  const name = readString(0, 100);
  const prefix = readString(345, 500);
  return {
    size: Number.parseInt(sizeText || '0', 8),
    type: String.fromCharCode(header[156] ?? 0),
    path: prefix ? `${prefix}/${name}` : name
  };
}

function readTarMetadata(type: string, bytes: Uint8Array, cursor: TarCursor): void {
  if (type === 'g') {
    return;
  }
  if (type === 'L') {
    cursor.path = decoder.decode(bytes).split('\0')[0]!;
    return;
  }
  const position = {offset: 0};
  while (position.offset < bytes.length) {
    const {key, value, end} = readPaxRecord(bytes, position.offset);
    if (key === 'path') {
      cursor.path = value;
    } else if (key === 'size') {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
        throw new Error('Unsupported LuaRocks tar file size.');
      }
      cursor.size = Number(value);
    } else if (key.startsWith('GNU.sparse.')) {
      throw new Error('Unsupported LuaRocks tar entry type x.');
    }
    position.offset = end;
  }
}

function readPaxRecord(bytes: Uint8Array, offset: number): {key: string; value: string; end: number} {
  const space = bytes.indexOf(32, offset);
  const lengthText = decoder.decode(bytes.subarray(offset, space));
  const length = Number(lengthText);
  const end = offset + length;
  if (
    space < offset ||
    !/^\d+$/.test(lengthText) ||
    !Number.isSafeInteger(length) ||
    length <= space - offset + 1 ||
    end > bytes.length ||
    bytes[end - 1] !== 10
  ) {
    throw new Error('Unsupported LuaRocks tar entry type x.');
  }
  const record = decoder.decode(bytes.subarray(space + 1, end - 1));
  const equals = record.indexOf('=');
  if (equals <= 0) {
    throw new Error('Unsupported LuaRocks tar entry type x.');
  }
  return {key: record.slice(0, equals), value: record.slice(equals + 1), end};
}
