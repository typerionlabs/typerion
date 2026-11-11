/*
 * A webR build of a CRAN package: a gzipped tar whose own index lists where each file's bytes lie, so
 * webR mounts it whole rather than unpacking it file by file. A locked package's archive is read from
 * the first source whose bytes match the lock's SHA-256, so a source that serves other bytes is passed
 * over and never installed.
 */

/*
 * Types.
 */

/** Where an archive may be read from. `read` gives `undefined` for a source that lacks the file. */
export type ArchiveSource = {
  readonly url: string;
  readonly read: () => Promise<ArrayBuffer | undefined>;
};

/**
 * The first matching source's bytes with their SHA-256, or why there are none: `changed` when a source
 * served bytes other than the pin's, `failed` when a source couldn't be read and none had the file, and
 * `missing` when no source had it.
 */
export type PinnedArchive =
  | {readonly kind: 'read'; readonly bytes: ArrayBuffer; readonly sha256: string}
  | {readonly kind: 'changed'}
  | {readonly kind: 'failed'; readonly error: string}
  | {readonly kind: 'missing'};

/** What a webR build says of its own files, which webR mounts it by. */
export type VfsIndex = {
  readonly files: readonly {readonly filename: string; readonly start: number; readonly end: number}[];
};

/*
 * Constants.
 */

/** A tar's block, which its headers and each file's data fill whole. */
const TAR_BLOCK = 512;

/** Where a tar header keeps each field this reads, as `[start, end)` byte offsets, in POSIX's layout. */
const TAR_HEADER = {name: [0, 100], size: [124, 136], typeFlag: [156, 157]} as const;

/** The type flags of a directory, a global header and a vendor's header, which carry no file. */
const NOT_A_FILE_FLAG = /5|g|[A-Z]/;

/**
 * The hint a webR build's last bytes give of where its index is: `wasm` in ASCII, then the index's
 * block and length, each a 32-bit integer at its offset from the hint's start.
 */
const INDEX_HINT = {magic: 2003133010, bytes: 16, blockAt: 8, lengthAt: 12} as const;

/** The entry a webR build keeps its index in, which a build without the hint is searched for. */
const INDEX_ENTRY_NAME = '.vfs-index.json';

/*
 * Helpers.
 */

/**
 * The first source's bytes, tried in order, that match `sha256`, or the first that has the file when
 * there is no hash to match. A source that throws is passed over, and its error is kept for when no
 * later source has the file.
 * @sideEffect Async I/O.
 */
export async function readPinnedArchive(
  sha256: string | undefined,
  sources: readonly ArchiveSource[]
): Promise<PinnedArchive> {
  // `let` for what the sources did before one matched, which decides how a miss reads.
  let isChanged = false;
  let failure: string | undefined;
  for (const source of sources) {
    const bytes = await source.read().catch((error: unknown) => {
      failure ??= error instanceof Error ? error.message : String(error);
      return undefined;
    });
    if (bytes === undefined) {
      continue;
    }
    const actual = await computeSha256Hex(bytes);
    if (sha256 === undefined || actual === sha256) {
      return {kind: 'read', bytes, sha256: actual};
    }
    isChanged = true;
  }
  if (isChanged) {
    return {kind: 'changed'};
  }
  return failure === undefined ? {kind: 'missing'} : {kind: 'failed', error: failure};
}

/** The SHA-256 of `bytes` in hex, as the notebook's lock writes it. */
export async function computeSha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The index of a webR build's files, from its inflated tar, as webR's own mount reads it: from the hint
 * in its last bytes, or else from its `.vfs-index.json` entry. `undefined` for a tar without one.
 */
export function readVfsIndex(tar: Uint8Array): VfsIndex | undefined {
  const place = readIndexHint(tar) ?? findTarEntry(tar, INDEX_ENTRY_NAME);
  if (place === undefined) {
    return undefined;
  }
  const start = TAR_BLOCK * place.block;
  const parsed: unknown = JSON.parse(new TextDecoder().decode(tar.subarray(start, start + place.length)));
  return checkIsVfsIndex(parsed) ? parsed : undefined;
}

/** Where the hint at a build's end puts its index, or `undefined` when it has no hint. */
function readIndexHint(tar: Uint8Array): {readonly block: number; readonly length: number} | undefined {
  if (tar.byteLength < INDEX_HINT.bytes) {
    return undefined;
  }
  const view = new DataView(tar.buffer, tar.byteOffset, tar.byteLength);
  const start = tar.byteLength - INDEX_HINT.bytes;
  const block = view.getInt32(start + INDEX_HINT.blockAt);
  const length = view.getInt32(start + INDEX_HINT.lengthAt);
  if (view.getInt32(start) !== INDEX_HINT.magic || block === 0 || length === 0) {
    return undefined;
  }
  return {block, length};
}

/**
 * A build's file as text, by its path within the package, as `DESCRIPTION`: from its index when it
 * has one, as webR mounts it, or else from the tar entry under the package's own folder.
 */
export function readArchiveText(
  tar: Uint8Array,
  index: VfsIndex | undefined,
  packageName: string,
  path: string
): string | undefined {
  const decoder = new TextDecoder();
  if (index !== undefined) {
    const file = index.files.find(entry => entry.filename === `/${path}`);
    return file === undefined ? undefined : decoder.decode(tar.subarray(file.start, file.end));
  }
  const place = findTarEntry(tar, `${packageName}/${path}`);
  if (place === undefined) {
    return undefined;
  }
  const start = TAR_BLOCK * place.block;
  return decoder.decode(tar.subarray(start, start + place.length));
}

/** Where a tar entry's data is, walking its headers, or `undefined` when it has none of that name. */
function findTarEntry(
  tar: Uint8Array,
  entryName: string
): {readonly block: number; readonly length: number} | undefined {
  const decoder = new TextDecoder();
  // `let` for the walk's place in the tar, which each header moves past its entry's data.
  let offset = 0;
  while (offset + TAR_BLOCK <= tar.byteLength) {
    const header = tar.subarray(offset, offset + TAR_BLOCK);
    offset += TAR_BLOCK;
    if (header.every(byte => byte === 0)) {
      return undefined;
    }
    if (NOT_A_FILE_FLAG.test(decoder.decode(header.subarray(...TAR_HEADER.typeFlag)))) {
      continue;
    }
    const name = decoder.decode(header.subarray(...TAR_HEADER.name)).replace(/\0+$/, '');
    const length = Number.parseInt(decoder.decode(header.subarray(...TAR_HEADER.size)), 8);
    if (name === entryName) {
      return {block: offset / TAR_BLOCK, length};
    }
    offset += TAR_BLOCK * Math.ceil(length / TAR_BLOCK);
  }
  return undefined;
}

function checkIsVfsIndex(value: unknown): value is VfsIndex {
  return typeof value === 'object' && value !== null && 'files' in value && Array.isArray(value.files);
}
