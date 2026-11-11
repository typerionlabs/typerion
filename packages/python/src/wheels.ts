import {Inflate} from 'fflate';

import {computeSha256} from '#/hash.ts';
import {PythonPackageError} from '#/packageErrors.ts';
import {normalizePythonPackageName} from '#/packageNames.ts';
import {createPypiClient} from '#/pypiClient.ts';
import type {
  PythonPackagePin,
  PythonWheel,
  PythonWheelClient,
  PythonWheelContents
} from '#/types/packages.ts';
import {readWheelArchiveEntries} from '#/zipDirectory.ts';
import type {WheelArchiveEntry} from '#/zipDirectory.ts';

/*
 * Types.
 */

type SourceBudget = {bytes: number};
type ArchiveScan = {
  archivePaths: Set<string>;
  installedPaths: Set<string>;
  modules: Set<string>;
  sourceBytes: number;
};

/*
 * Constants.
 */

/** A wheel's own metadata, which names what it requires. */
const METADATA_PATH_PATTERN = /^[^/]+\.dist-info\/METADATA$/;

/** Python reads metadata headers in any case, as an email's are read. */
const REQUIRES_DIST_PATTERN = /^Requires-Dist:\s*([A-Za-z0-9][A-Za-z0-9._-]*)/gim;

const MAX_FILE_SOURCE_BYTES = 8_000_000;
const MAX_WHEEL_SOURCE_BYTES = 32_000_000;
const MAX_WHEEL_ARCHIVE_ENTRIES = 5_000;
const MAX_ACQUISITION_SOURCE_BYTES = 64_000_000;
// Check actual output between compressed slices without claiming an allocator or process RAM cap.
const INFLATE_INPUT_CHUNK_BYTES = 1024;
const STORED_COMPRESSION = 0;
const DEFLATE_COMPRESSION = 8;

const SOURCE_FILE_PATTERN = /(?:\.pyi?|(?:^|\/)py\.typed)$/;
const MODULE_NAME_PATTERN = /^[\p{ID_Start}_][\p{ID_Continue}]*$/u;
const SHA256_PATTERN = /^[a-f\d]{64}$/i;
const SOURCE_DECODER = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});

/** @sideEffect The returned client fetches locked release metadata and verifies wheel bytes. */
export function createPythonWheelClient(fetchFile: typeof fetch = fetch): PythonWheelClient {
  const pypi = createPypiClient(fetchFile);
  let budget: SourceBudget | undefined;
  const downloadVerified = async (wheel: PythonWheel): Promise<Uint8Array<ArrayBuffer>> => {
    const bytes = await pypi.download(wheel);
    await checkIntegrity(wheel, bytes);
    return bytes;
  };
  return {
    locate: (name: string, pin: PythonPackagePin): Promise<PythonWheel> => pypi.locate(name, pin),
    downloadVerified,
    read: async (wheel: PythonWheel, bytes?: Uint8Array<ArrayBuffer>): Promise<PythonWheelContents> => {
      let archive = bytes;
      if (archive === undefined) {
        archive = await downloadVerified(wheel);
      } else {
        await checkIntegrity(wheel, archive);
      }
      budget ??= {bytes: 0};
      return readContents(wheel, archive, budget);
    }
  };
}

/*
 * Helpers.
 */

/** Refuses a project whose checked wheel does not supply the actual imported root. */
export function checkWheelProvidesModule(contents: PythonWheelContents, module: string): void {
  if (!contents.modules.has(module)) {
    throw new PythonPackageError(
      'module-mismatch',
      `The locked wheel for ${contents.wheel.name}@${contents.wheel.version} does not provide Python module ${module}.`
    );
  }
}

async function checkIntegrity(wheel: PythonWheel, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  const sha256 = await computeSha256(bytes, 'hex');
  if (!SHA256_PATTERN.test(wheel.sha256) || sha256 !== wheel.sha256.toLowerCase()) {
    throw new PythonPackageError(
      'integrity',
      `The wheel for ${wheel.name}@${wheel.version} does not match its locked SHA-256 digest.`
    );
  }
}

/** @sideEffect Charges successfully decoded source bytes to this acquisition. */
function readContents(
  wheel: PythonWheel,
  bytes: Uint8Array<ArrayBuffer>,
  budget: SourceBudget
): PythonWheelContents {
  try {
    const scan: ArchiveScan = {
      archivePaths: new Set(),
      installedPaths: new Set(),
      modules: new Set(),
      sourceBytes: 0
    };
    const sources = new Map<string, string>();
    const requires = new Set<string>();
    readWheelArchiveEntries(bytes, MAX_WHEEL_ARCHIVE_ENTRIES, file => {
      if (METADATA_PATH_PATTERN.test(file.name)) {
        checkMetadataSize(file);
        for (const name of readRequiredNames(SOURCE_DECODER.decode(readArchiveSource(bytes, file)))) {
          requires.add(name);
        }
      }
      const path = admitArchiveEntry(file, scan, budget);
      if (path !== undefined) {
        sources.set(path, SOURCE_DECODER.decode(readArchiveSource(bytes, file)));
      }
    });
    budget.bytes += scan.sourceBytes;
    return {wheel, sources, modules: scan.modules, requires};
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    const code = cause instanceof PythonPackageError ? cause.code : 'invalid-wheel';
    throw new PythonPackageError(
      code,
      `Cannot read the wheel for ${wheel.name}@${wheel.version}: ${reason}`,
      {
        cause
      }
    );
  }
}

function readArchiveSource(bytes: Uint8Array<ArrayBuffer>, file: WheelArchiveEntry): Uint8Array<ArrayBuffer> {
  const compressed = bytes.subarray(file.dataOffset, file.dataOffset + file.size);
  if (file.compression === STORED_COMPRESSION) {
    return compressed;
  }
  if (file.compression !== DEFLATE_COMPRESSION) {
    throw new Error(`ZIP member ${file.name} uses unsupported compression ${file.compression}.`);
  }
  const output = new Uint8Array(file.originalSize);
  let written = 0;
  const inflater = new Inflate(chunk => {
    if (chunk.byteLength > output.byteLength - written) {
      throw new Error(`ZIP member ${file.name} exceeds its admitted expanded size.`);
    }
    output.set(chunk, written);
    written += chunk.byteLength;
  });
  let offset = 0;
  do {
    const end = Math.min(offset + INFLATE_INPUT_CHUNK_BYTES, compressed.byteLength);
    const isFinal = end === compressed.byteLength;
    inflater.push(compressed.subarray(offset, end), isFinal);
    offset = end;
  } while (offset < compressed.byteLength);
  if (written !== file.originalSize) {
    throw new Error(`ZIP member ${file.name} does not match its admitted expanded size.`);
  }
  return output;
}

/** @sideEffect Admits one archive member into the wheel's source budget. */
function admitArchiveEntry(
  file: WheelArchiveEntry,
  scan: ArchiveScan,
  budget: SourceBudget
): string | undefined {
  if (file.compression === STORED_COMPRESSION && file.size !== file.originalSize) {
    throw new Error(`Stored ZIP member ${file.name} has inconsistent compressed and expanded sizes.`);
  }
  const path = admitArchivePath(file.name, scan);
  if (path === undefined) {
    return undefined;
  }
  const module = runtimeModule(path);
  if (module !== undefined) {
    scan.modules.add(module);
  }
  if (!SOURCE_FILE_PATTERN.test(path)) {
    return undefined;
  }
  chargeSourceBytes(file, scan, budget);
  return path;
}

/** @sideEffect Reserves each archive and installed path before extracting its contents. */
function admitArchivePath(name: string, scan: ArchiveScan): string | undefined {
  if (scan.archivePaths.size >= MAX_WHEEL_ARCHIVE_ENTRIES) {
    throw new PythonPackageError(
      'source-limit',
      `A Python wheel is limited to ${MAX_WHEEL_ARCHIVE_ENTRIES} archive entries.`
    );
  }
  checkArchivePath(name);
  if (scan.archivePaths.has(name)) {
    throw new Error(`Duplicate archive path ${name}.`);
  }
  scan.archivePaths.add(name);
  if (name.endsWith('/')) {
    return undefined;
  }
  const path = installedPath(name);
  if (path === undefined) {
    return undefined;
  }
  if (scan.installedPaths.has(path)) {
    throw new Error(`Conflicting installed path ${path}.`);
  }
  scan.installedPaths.add(path);
  return path;
}

/** @sideEffect Reserves declared expanded bytes before native ZIP inflation. */
function chargeSourceBytes(file: WheelArchiveEntry, scan: ArchiveScan, budget: SourceBudget): void {
  if (file.originalSize > MAX_FILE_SOURCE_BYTES) {
    throw new PythonPackageError(
      'source-limit',
      `Python source file ${file.name} is limited to ${MAX_FILE_SOURCE_BYTES} expanded bytes.`
    );
  }
  const sourceBytes = scan.sourceBytes + file.originalSize;
  if (sourceBytes > MAX_WHEEL_SOURCE_BYTES) {
    throw new PythonPackageError(
      'source-limit',
      `A Python wheel is limited to ${MAX_WHEEL_SOURCE_BYTES} expanded source bytes.`
    );
  }
  if (budget.bytes + sourceBytes > MAX_ACQUISITION_SOURCE_BYTES) {
    throw new PythonPackageError(
      'source-limit',
      `Python package acquisition is limited to ${MAX_ACQUISITION_SOURCE_BYTES} expanded source bytes.`
    );
  }
  scan.sourceBytes = sourceBytes;
}

function checkArchivePath(path: string): void {
  const parts = path.endsWith('/') ? path.slice(0, -1).split('/') : path.split('/');
  if (
    path.includes('\\') ||
    path.includes('\0') ||
    /^[a-z]:/i.test(path) ||
    parts.some(part => part === '' || part === '.' || part === '..')
  ) {
    throw new Error(`Unsafe archive path ${JSON.stringify(path)}.`);
  }
}

/** Wheel data directories spread into their installation schemes, not into an import root. */
function installedPath(path: string): string | undefined {
  const [root, scheme, ...rest] = path.split('/');
  if (root === undefined || root.endsWith('.dist-info')) {
    return undefined;
  }
  if (!root.endsWith('.data')) {
    return path;
  }
  if ((scheme === 'purelib' || scheme === 'platlib') && rest.length > 0) {
    return rest.join('/');
  }
  return undefined;
}

/** A wheel's metadata is read whole, so a size past any real one is refused before it inflates. */
function checkMetadataSize(file: WheelArchiveEntry): void {
  if (file.originalSize > MAX_FILE_SOURCE_BYTES) {
    throw new PythonPackageError(
      'source-limit',
      `A Python wheel's metadata is limited to ${MAX_FILE_SOURCE_BYTES} bytes.`
    );
  }
}

/** `Requires-Dist: idna (>=2.5) ; extra == "socks"` names `idna`. */
function readRequiredNames(metadata: string): readonly string[] {
  return [...metadata.matchAll(REQUIRES_DIST_PATTERN)].flatMap(match =>
    match[1] === undefined ? [] : [normalizePythonPackageName(match[1])]
  );
}

function runtimeModule(path: string): string | undefined {
  if (!path.endsWith('.py')) {
    return undefined;
  }
  const root = path.includes('/') ? path.split('/')[0] : path.slice(0, -'.py'.length);
  return root !== undefined && MODULE_NAME_PATTERN.test(root) ? root : undefined;
}
