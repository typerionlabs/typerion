import {gunzipSync, unzipSync} from 'fflate';

/*
 * Constants.
 */

const decoder = new TextDecoder();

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
  const cursor = {offset: 0};
  while (cursor.offset + 512 <= bytes.length) {
    const header = bytes.subarray(cursor.offset, cursor.offset + 512);
    if (header.every(byte => byte === 0)) {
      return files;
    }
    cursor.offset = readTarEntry(bytes, header, cursor.offset + 512, files);
  }
  throw new Error('Truncated LuaRocks tar archive.');
}

function readTarEntry(
  bytes: Uint8Array,
  header: Uint8Array,
  offset: number,
  files: Map<string, Uint8Array>
): number {
  const readString = (start: number, end: number): string =>
    decoder.decode(header.subarray(start, end)).split('\0')[0]!.trim();
  const sizeText = readString(124, 136);
  if (!/^[0-7]*$/.test(sizeText)) {
    throw new Error('Unsupported LuaRocks tar file size.');
  }
  const size = Number.parseInt(sizeText || '0', 8);
  const name = readString(0, 100);
  const prefix = readString(345, 500);
  const path = prefix ? `${prefix}/${name}` : name;
  const type = header[156];
  if (offset + size > bytes.length) {
    throw new Error('Truncated LuaRocks tar archive.');
  }
  if (type === 0 || type === 48) {
    addFile(files, path, bytes.slice(offset, offset + size));
  } else if (type !== 53) {
    throw new Error(`Unsupported LuaRocks tar entry type ${String.fromCharCode(type ?? 0)}.`);
  }
  return offset + Math.ceil(size / 512) * 512;
}
