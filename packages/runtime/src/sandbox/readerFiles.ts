import * as v from 'valibot';

import {prepareTableClone, restoreTableColumns} from '#/sandbox/tableColumns.ts';
import type {LaneInput, LaneLanguage} from '#/sandbox/workerLane.ts';
import {fileChoiceSchema} from '#/schemas/controls.ts';
import type {ControlSnapshot, NativeFileControl} from '#/schemas/controls.ts';

/*
 * Types.
 */

export type ReaderFileWriter = {
  readonly write: (bytes: Uint8Array, position: number) => void | Promise<void>;
  readonly close: () => void | Promise<void>;
};

export type ReaderFileSystem = {
  readonly open: (path: string) => ReaderFileWriter | Promise<ReaderFileWriter>;
  readonly remove: (paths: readonly string[]) => void | Promise<void>;
  readonly protect: (paths: readonly string[]) => void | Promise<void>;
};

/** The key follows a genuine immutable file through structured clone, not its mutable display metadata. */
export type ReaderFileReference = {readonly key: string; readonly file: File};

export type ReaderFileOccurrence =
  | {readonly kind: 'property'; readonly container: object; readonly name: string; readonly fileKey: string}
  | {
      readonly kind: 'map-key' | 'map-value' | 'set-value';
      readonly container: object;
      readonly index: number;
      readonly fileKey: string;
    };

export type NativeFileStart = Omit<ControlSnapshot, 'kind' | 'value'> & {
  readonly kind: 'file';
  readonly value: {readonly key: string; readonly revision: number; readonly fileKeys: readonly string[]};
};

export type ReaderFileValue = ReaderFileOwner & {
  readonly key: string;
  readonly path: string;
  readonly file: File;
};
export type ReaderFileOwner = {readonly modulePath: string; readonly generation: number};
export type ReaderFileResolver = (
  modulePath: string,
  generation: number,
  referenceKey: string
) => ReaderFileValue;

type StagedFile = Omit<ReaderFileValue, 'file'> & {file: File};
type Owner = {readonly generation: number; readonly files: Map<string, StagedFile>};
type FileVisitor = (
  file: File,
  container: object,
  kind: ReaderFileOccurrence['kind'],
  member: string | number
) => void;

type ReaderFileSlot =
  | {readonly kind: 'property'; readonly container: object; readonly name: string}
  | {
      readonly kind: 'map-key' | 'map-value' | 'set-value';
      readonly container: object;
      readonly index: number;
    };
type ReaderCaptureGroup = {key: string | undefined};
type ReaderCaptureOccurrence = ReaderFileSlot & {readonly group: ReaderCaptureGroup};

type ReaderCloneTransport = {
  readonly table: ReturnType<typeof prepareTableClone>;
  readonly occurrences: ReadonlySet<ReaderCaptureOccurrence>;
};

type ReaderNativeLeafConstructor = {
  readonly [Symbol.hasInstance]: (value: unknown) => boolean;
};

/*
 * Constants.
 */

/** Bounds the temporary read buffer, not interpreter or notebook memory. */
const FILE_CHUNK_BYTES = 1_048_576;

const FILE_KEY_WORDS = 4;
const FILE_KEY_HEX_WIDTH = 8;
const fillFileKey = crypto.getRandomValues.bind(crypto);

const keyByFile = new WeakMap<File, string>();
const nativeFileKey = Symbol('reader file reference');
const EMPTY_FILE_OCCURRENCES: readonly ReaderFileOccurrence[] = [];
const EMPTY_CAPTURE_FILE_OCCURRENCES: ReadonlySet<ReaderCaptureOccurrence> = new Set();
const EMPTY_FILE_REFERENCES: readonly ReaderFileReference[] = [];
const EMPTY_NATIVE_FILE_STARTS: readonly NativeFileStart[] = [];

/**
 * Native clone copies intrinsic payloads, not arbitrary expandos. FileList remains a File container.
 * Catalog:
 * https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm#supported_types
 */
const READER_NATIVE_LEAF_CONSTRUCTORS = [
  ...[
    'Blob',
    'Date',
    'RegExp',
    'Error',
    'Number',
    'Boolean',
    'String',
    'BigInt',
    'ArrayBuffer',
    'SharedArrayBuffer',
    'AudioData',
    'CropTarget',
    'CryptoKey',
    'DOMException',
    'DOMMatrix',
    'DOMMatrixReadOnly',
    'DOMPoint',
    'DOMPointReadOnly',
    'DOMQuad',
    'DOMRect',
    'DOMRectReadOnly',
    'EncodedAudioChunk',
    'EncodedVideoChunk',
    'FencedFrameConfig',
    'FileSystemDirectoryHandle',
    'FileSystemFileHandle',
    'FileSystemHandle',
    'GPUCompilationInfo',
    'GPUCompilationMessage',
    'GPUPipelineError',
    'ImageBitmap',
    'ImageData',
    'RTCCertificate',
    'RTCEncodedAudioFrame',
    'RTCEncodedVideoFrame',
    'VideoFrame',
    'WebTransportError'
  ].map((name): unknown => Reflect.get(globalThis, name)),
  typeof WebAssembly === 'undefined' ? undefined : WebAssembly.Module
].filter((constructor): constructor is ReaderNativeLeafConstructor => typeof constructor === 'function');

/** @sideEffect Owns native files until their choice or importing namespace is replaced or retired. */
export function createReaderFileStager(fs: ReaderFileSystem) {
  const owners = new Map<string, Owner>();
  const fileByPath = new Map<string, File>();
  const scope = createReaderFileKey();
  let nextPath = 0;

  const remove = async (owner: Owner, keys: readonly string[]): Promise<void> => {
    const paths = keys.flatMap(key => owner.files.get(key)?.path ?? []);
    if (paths.length === 0) {
      return;
    }
    await fs.remove(paths);
    for (const key of keys) {
      const staged = owner.files.get(key);
      if (staged === undefined) {
        continue;
      }
      fileByPath.delete(staged.path);
      owner.files.delete(key);
    }
  };

  const drop = async (modulePath: string, generation?: number): Promise<void> => {
    const owner = owners.get(modulePath);
    if (owner === undefined || (generation !== undefined && owner.generation !== generation)) {
      return;
    }
    await remove(owner, [...owner.files.keys()]);
    owners.delete(modulePath);
  };

  const read: ReaderFileResolver = (modulePath, generation, referenceKey) => {
    const owner = owners.get(modulePath);
    const staged = owner?.generation === generation ? owner.files.get(referenceKey) : undefined;
    if (staged === undefined || fileByPath.get(staged.path) !== staged.file) {
      throw new Error('This file has no live native staging owner. Run its importing cell again.');
    }
    return staged;
  };

  /** @sideEffect Retires stale owners and releases files absent from this namespace's new inputs. */
  async function prepareOwner(
    modulePath: string,
    generation: number,
    livePaths: readonly string[],
    references: readonly ReaderFileReference[]
  ): Promise<Owner | undefined> {
    // The union may span several independently validated input budgets.
    const live = new Set(livePaths);
    for (const [path, owner] of owners) {
      if (
        (!live.has(path) && path !== modulePath) ||
        (path === modulePath && owner.generation !== generation)
      ) {
        await drop(path);
      }
    }
    const previous = owners.get(modulePath);
    const retained = new Set(references.map(reference => reference.key));
    if (previous !== undefined) {
      await remove(
        previous,
        [...previous.files.keys()].filter(key => !retained.has(key))
      );
    }
    if (references.length === 0) {
      owners.delete(modulePath);
      return undefined;
    }
    const owner = previous ?? {generation, files: new Map<string, StagedFile>()};
    owners.set(modulePath, owner);
    return owner;
  }

  /** @sideEffect Reserves a unique native path without reusing retired or restarted worker paths. */
  function createOwnedFile(modulePath: string, generation: number, key: string, file: File): StagedFile {
    // The escaped name keeps format suffixes.
    const path = `/tmp/typerion-reader-${scope}-${nextPath}-${encodeURIComponent(file.name)}`;
    nextPath += 1;
    return {modulePath, generation, key, path, file};
  }

  return {
    drop,
    read,
    bind: (
      modulePath: string,
      generation: number,
      inputs: Readonly<Record<string, LaneInput>>,
      occurrences: readonly ReaderFileOccurrence[] = EMPTY_FILE_OCCURRENCES
    ): void => {
      if (occurrences.length === 0) {
        return;
      }
      const {containers} = walkReaderFileGraph(inputs);
      for (const occurrence of occurrences) {
        read(modulePath, generation, occurrence.fileKey);
        bindNativeFileKey(readOccurrenceFile(occurrence, containers), occurrence.fileKey);
      }
    },
    stage: async (
      modulePath: string,
      generation: number,
      livePaths: readonly string[],
      references: readonly ReaderFileReference[] = EMPTY_FILE_REFERENCES,
      controls: readonly NativeFileStart[] = EMPTY_NATIVE_FILE_STARTS
    ): Promise<void> => {
      validateNativeStarts(references, controls);
      const owner = await prepareOwner(modulePath, generation, livePaths, references);
      if (owner === undefined) {
        return;
      }
      const created: string[] = [];
      try {
        for (const {key, file} of references) {
          const previous = owner.files.get(key);
          const staged = previous ?? createOwnedFile(modulePath, generation, key, file);
          if (previous === undefined) {
            owner.files.set(key, staged);
            created.push(staged.path);
            await writeFileChunks(fs, staged.path, file);
          }
          staged.file = file;
          bindNativeFileKey(file, key);
          fileByPath.set(staged.path, file);
        }
        if (created.length > 0) {
          await fs.protect(created);
        }
      } catch (error) {
        try {
          await drop(modulePath, generation);
        } catch (cleanup) {
          throw new AggregateError([error, cleanup], 'Staging and cleanup of this reader file both failed.');
        }
        throw error;
      }
    },
    settle: async (
      modulePath: string,
      generation: number,
      inputs: readonly ReaderFileReference[] = EMPTY_FILE_REFERENCES,
      starts: readonly NativeFileStart[] = EMPTY_NATIVE_FILE_STARTS,
      controls: readonly NativeFileControl[]
    ): Promise<void> => {
      const owner = owners.get(modulePath);
      if (owner === undefined || owner.generation !== generation) {
        return;
      }
      const retained = new Set(inputs.map(reference => reference.key));
      const live = new Set(controls.map(control => control.key));
      for (const start of starts) {
        if (!live.has(start.value.key)) {
          continue;
        }
        for (const key of start.value.fileKeys) {
          read(modulePath, generation, key);
          retained.add(key);
        }
      }
      await remove(
        owner,
        [...owner.files.keys()].filter(key => !retained.has(key))
      );
      if (owner.files.size === 0) {
        owners.delete(modulePath);
      }
    }
  };
}

/*
 * Helpers.
 */

/** @sideEffect Creates a random file identity without requiring a secure context. */
export function createReaderFileKey(): string {
  const words = fillFileKey(new Uint32Array(FILE_KEY_WORDS));
  let key = '';
  for (const word of words) {
    key += word.toString(16).padStart(FILE_KEY_HEX_WIDTH, '0');
  }
  return key;
}

/**
 * Reuses the input codec's native clone as its run snapshot.
 * Returns `undefined` only when the native clone refuses the value.
 * @sideEffect Retains known file keys and table schema only through owned data-property containers.
 */
export function captureReaderValue<Value>(value: Value): {readonly value: Value} | undefined {
  if (value === null || typeof value !== 'object' || checkIsReaderFileLeaf(value)) {
    return captureReaderLeaf(value);
  }
  const transport = prepareReaderSnapshot(value);
  if (transport === undefined) {
    return undefined;
  }
  let captured: ReaderCloneTransport;
  try {
    captured = structuredClone(transport);
  } catch {
    return undefined;
  }
  restoreReaderSnapshot(captured);
  return {value: captured.table.value as Value};
}

/** @sideEffect Clones a native leaf once and retains its known file identity. */
function captureReaderLeaf<Value>(value: Value): {readonly value: Value} | undefined {
  const key = value instanceof File ? keyByFile.get(value) : undefined;
  let snapshot: Value;
  try {
    snapshot = structuredClone(value);
  } catch {
    return undefined;
  }
  if (value instanceof File) {
    if (!(snapshot instanceof File)) {
      throw new TypeError('The native input codec did not retain a genuine file.');
    }
    keyByFile.set(snapshot, key ?? createReaderFileKey());
  }
  return {value: snapshot};
}

/** @sideEffect Collects sidecars without accessors and probes native refusal only if preparation fails. */
function prepareReaderSnapshot(value: unknown): ReaderCloneTransport | undefined {
  try {
    const table = prepareTableClone(value);
    const files = collectCaptureFileMetadata(table);
    return {table, occurrences: files.isDataGraph ? files.occurrences : EMPTY_CAPTURE_FILE_OCCURRENCES};
  } catch (preparationError) {
    // Native refusal is local to this export. Cloneable values must still report preparation faults.
    try {
      structuredClone(value);
    } catch {
      return undefined;
    }
    throw preparationError;
  }
}

/** @sideEffect Restores table schema and file identities only on reachable captured containers. */
function restoreReaderSnapshot(captured: ReaderCloneTransport): void {
  restoreTableColumns(captured.table);
  if (captured.occurrences.size === 0) {
    return;
  }
  const {containers} = walkReaderFileGraph(captured.table);
  for (const occurrence of captured.occurrences) {
    const file = readOccurrenceFile(occurrence, containers);
    occurrence.group.key ??= readFileKey(file);
    keyByFile.set(file, occurrence.group.key);
  }
}

/** @sideEffect Captures immutable file keys for foreign inputs and the native body's actual start. */
export function prepareReaderFileInputs(
  inputs: Readonly<Record<string, LaneInput>>,
  starts: readonly ControlSnapshot[],
  language: LaneLanguage
) {
  const references = new Map<string, ReaderFileReference>();
  const occurrences: ReaderFileOccurrence[] = [];
  for (const input of Object.values(inputs)) {
    if (input.language === language) {
      continue;
    }
    const files = collectFileMetadata(input.values, references, occurrences);
    if (!files.isDataGraph) {
      throw new TypeError('Native file inputs need their captured data-property snapshot.');
    }
  }
  const inputReferences = [...references.values()];
  const controls: NativeFileStart[] = [];
  for (const start of starts) {
    if (start.kind !== 'file') {
      continue;
    }
    const parsed = v.safeParse(fileChoiceSchema, start.value);
    if (!parsed.success) {
      throw new RangeError(parsed.issues[0].message);
    }
    const {key, revision, files} = parsed.output;
    const fileKeys = files.map(file => {
      const referenceKey = readFileKey(file);
      if (!references.has(referenceKey)) {
        references.set(referenceKey, {key: referenceKey, file});
      }
      return referenceKey;
    });
    controls.push({...start, kind: 'file', value: {key, revision, fileKeys}});
  }
  return {
    references: references.size === inputReferences.length ? inputReferences : [...references.values()],
    inputReferences,
    occurrences,
    controls
  };
}

/** The explicit key bound to this worker-owned transport occurrence before native conversion. */
export function readReaderFileKey(file: File): string {
  const key: unknown = Object.getOwnPropertyDescriptor(file, nativeFileKey)?.value;
  if (typeof key !== 'string') {
    throw new Error('This file has no native reference key. Run its importing cell again.');
  }
  return key;
}

/** @sideEffect Assigns a native input file its opaque key without changing the file's properties. */
function readFileKey(file: File): string {
  let key = keyByFile.get(file);
  if (key === undefined) {
    key = createReaderFileKey();
    keyByFile.set(file, key);
  }
  return key;
}

/** @sideEffect Binds a worker-owned transport clone to its explicitly received key. */
function bindNativeFileKey(file: File, key: string): void {
  const existing = Object.getOwnPropertyDescriptor(file, nativeFileKey);
  if (existing !== undefined) {
    if (existing.value !== key) {
      throw new Error('This native file occurrence has contradictory reference keys.');
    }
    return;
  }
  Object.defineProperty(file, nativeFileKey, {value: key});
}

function validateNativeStarts(
  references: readonly ReaderFileReference[],
  controls: readonly NativeFileStart[]
): void {
  if (references.length === 0 && controls.length === 0) {
    return;
  }
  const byKey = new Map<string, File>();
  for (const reference of references) {
    if (!(reference.file instanceof File) || byKey.has(reference.key)) {
      throw new TypeError('Native file references must contain unique keys and genuine files.');
    }
    byKey.set(reference.key, reference.file);
  }
  for (const start of controls) {
    const files = start.value.fileKeys.map(key => {
      const file = byKey.get(key);
      if (file === undefined) {
        throw new Error('A native file input refers to an unknown file key.');
      }
      return file;
    });
    const choice = v.safeParse(fileChoiceSchema, {
      key: start.value.key,
      revision: start.value.revision,
      files
    });
    if (!choice.success) {
      throw new RangeError(choice.issues[0].message);
    }
  }
}

/** @sideEffect Groups source occurrences without assigning keys before their native capture. */
function collectCaptureFileMetadata(value: unknown) {
  const source: {
    groups?: WeakMap<File, ReaderCaptureGroup>;
    occurrences?: Set<ReaderCaptureOccurrence>;
  } = {};
  const {isDataGraph} = walkReaderFileGraph(value, (file, container, kind, member) => {
    const groups = (source.groups ??= new WeakMap());
    const group = groups.get(file) ?? {key: keyByFile.get(file)};
    groups.set(file, group);
    const occurrence = createCaptureFileOccurrence(container, kind, member, group);
    if (occurrence !== undefined) {
      (source.occurrences ??= new Set()).add(occurrence);
    }
  });
  return {occurrences: source.occurrences ?? EMPTY_CAPTURE_FILE_OCCURRENCES, isDataGraph};
}

function createCaptureFileOccurrence(
  container: object,
  kind: ReaderFileOccurrence['kind'],
  member: string | number,
  group: ReaderCaptureGroup
): ReaderCaptureOccurrence | undefined {
  if (kind === 'property' && typeof member === 'string') {
    return {kind, container, name: member, group};
  }
  if (kind !== 'property' && typeof member === 'number') {
    return {kind, container, index: member, group};
  }
  return undefined;
}

/** @sideEffect Records each file leaf while leaving accessor evaluation to the native clone. */
function collectFileMetadata(
  value: unknown,
  references?: Map<string, ReaderFileReference>,
  target?: ReaderFileOccurrence[]
) {
  let occurrences = target;
  const {isDataGraph} = walkReaderFileGraph(value, (file, container, kind, member) => {
    const key = readFileKey(file);
    if (references !== undefined && !references.has(key)) {
      references.set(key, {key, file});
    }
    const occurrence = createFileOccurrence(container, kind, member, key);
    if (occurrence !== undefined) {
      occurrences ??= [];
      occurrences.push(occurrence);
    }
  });
  return {occurrences: occurrences ?? EMPTY_FILE_OCCURRENCES, isDataGraph};
}

function createFileOccurrence(
  container: object,
  kind: ReaderFileOccurrence['kind'],
  member: string | number,
  fileKey: string
): ReaderFileOccurrence | undefined {
  if (kind === 'property' && typeof member === 'string') {
    return {kind, container, name: member, fileKey};
  }
  if (kind !== 'property' && typeof member === 'number') {
    return {kind, container, index: member, fileKey};
  }
  return undefined;
}

/** @sideEffect Calls `onFile` for data-property file leaves without evaluating accessors. */
function walkReaderFileGraph(value: unknown, onFile?: FileVisitor) {
  const containers = new WeakSet<object>();
  return {containers, isDataGraph: visitReaderFileGraph(value, containers, onFile)};
}

/** @sideEffect Tracks reachable containers and visits their native graph kind. */
function visitReaderFileGraph(part: unknown, containers: WeakSet<object>, onFile?: FileVisitor): boolean {
  if (part === null || typeof part !== 'object' || containers.has(part)) {
    return true;
  }
  containers.add(part);
  if (checkIsReaderFileLeaf(part)) {
    return true;
  }
  if (part instanceof Map) {
    return visitReaderFileMap(part, containers, onFile);
  }
  if (part instanceof Set) {
    return visitReaderFileSet(part, containers, onFile);
  }
  return visitReaderFileProperties(part, containers, onFile);
}

function checkIsReaderFileLeaf(value: object): boolean {
  if (Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype === Object.prototype || prototype === null || value instanceof Map || value instanceof Set) {
    return false;
  }
  if (ArrayBuffer.isView(value)) {
    return true;
  }
  for (const constructor of READER_NATIVE_LEAF_CONSTRUCTORS) {
    if (value instanceof constructor) {
      return true;
    }
  }
  return false;
}

/** @sideEffect Reports file leaves or continues through their shared container graph. */
function visitReaderFileMember(
  member: unknown,
  container: object,
  kind: ReaderFileOccurrence['kind'],
  name: string | number,
  containers: WeakSet<object>,
  onFile?: FileVisitor
): boolean {
  if (member instanceof File) {
    onFile?.(member, container, kind, name);
    return true;
  }
  return visitReaderFileGraph(member, containers, onFile);
}

/** @sideEffect Visits native Map keys and values in their occurrence order. */
function visitReaderFileMap(
  part: Map<unknown, unknown>,
  containers: WeakSet<object>,
  onFile?: FileVisitor
): boolean {
  let index = 0;
  for (const [key, member] of Map.prototype.entries.call(part)) {
    if (
      !visitReaderFileMember(key, part, 'map-key', index, containers, onFile) ||
      !visitReaderFileMember(member, part, 'map-value', index, containers, onFile)
    ) {
      return false;
    }
    index += 1;
  }
  return true;
}

/** @sideEffect Visits native Set values in their occurrence order. */
function visitReaderFileSet(part: Set<unknown>, containers: WeakSet<object>, onFile?: FileVisitor): boolean {
  let index = 0;
  for (const member of Set.prototype.values.call(part)) {
    if (!visitReaderFileMember(member, part, 'set-value', index, containers, onFile)) {
      return false;
    }
    index += 1;
  }
  return true;
}

/** @sideEffect Visits own enumerable data properties without evaluating accessors. */
function visitReaderFileProperties(part: object, containers: WeakSet<object>, onFile?: FileVisitor): boolean {
  for (const name in part) {
    const descriptor = Object.getOwnPropertyDescriptor(part, name);
    if (descriptor === undefined) {
      continue;
    }
    if (
      !Object.hasOwn(descriptor, 'value') ||
      !visitReaderFileMember(descriptor.value, part, 'property', name, containers, onFile)
    ) {
      return false;
    }
  }
  return true;
}

function readOccurrenceFile(occurrence: ReaderFileSlot, containers: WeakSet<object>): File {
  if (!containers.has(occurrence.container)) {
    throw new Error('Native file metadata names a container outside its captured inputs.');
  }
  let file: unknown;
  if (occurrence.kind === 'property') {
    const descriptor = Object.getOwnPropertyDescriptor(occurrence.container, occurrence.name);
    if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
      throw new Error('Native file metadata must name an own data property.');
    }
    file = descriptor.value;
  } else {
    file = readIndexedFile(occurrence);
  }
  if (!(file instanceof File)) {
    throw new Error('Native file metadata must name a genuine file.');
  }
  return file;
}

function readIndexedFile(occurrence: Exclude<ReaderFileSlot, {readonly kind: 'property'}>): unknown {
  const {container, index, kind} = occurrence;
  if (!Number.isSafeInteger(index) || index < 0) {
    throw new Error('Native file metadata has an invalid container position.');
  }
  if (kind === 'set-value' && container instanceof Set) {
    return readSetPosition(container, index);
  }
  if (kind !== 'set-value' && container instanceof Map) {
    return readMapPosition(container, index, kind);
  }
  throw new Error('Native file metadata names a missing container position.');
}

function readSetPosition(container: Set<unknown>, index: number): unknown {
  let position = 0;
  for (const value of Set.prototype.values.call(container)) {
    if (position === index) {
      return value;
    }
    position += 1;
  }
  throw new Error('Native file metadata names a missing container position.');
}

function readMapPosition(
  container: Map<unknown, unknown>,
  index: number,
  kind: 'map-key' | 'map-value'
): unknown {
  let position = 0;
  for (const [key, value] of Map.prototype.entries.call(container)) {
    if (position === index) {
      return kind === 'map-key' ? key : value;
    }
    position += 1;
  }
  throw new Error('Native file metadata names a missing container position.');
}

/** @sideEffect Writes one file sequentially and releases its native stream even if a chunk refuses. */
async function writeFileChunks(fs: ReaderFileSystem, path: string, file: File): Promise<void> {
  const writer = await fs.open(path);
  try {
    for (let position = 0; position < file.size; position += FILE_CHUNK_BYTES) {
      const bytes = new Uint8Array(await file.slice(position, position + FILE_CHUNK_BYTES).arrayBuffer());
      await writer.write(bytes, position);
    }
  } finally {
    await writer.close();
  }
}
