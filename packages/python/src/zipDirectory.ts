import {strFromU8} from 'fflate';
import type {UnzipFileInfo} from 'fflate';

import {PythonPackageError} from '#/packageErrors.ts';

/*
 * Types.
 */

export type WheelArchiveEntry = UnzipFileInfo & {readonly dataOffset: number};

type EntryFields = {
  size: number;
  originalSize: number;
  headerOffset: number;
};

type Directory = {
  readonly start: number;
  readonly length: number;
  readonly entries: number;
  readonly trailer: number;
};

/*
 * Constants.
 */

const ZIP_IS_LITTLE_ENDIAN = true;
const END_BYTES = 22;
const DIRECTORY_ENTRY_BYTES = 46;
const LOCAL_HEADER_BYTES = 30;
const EXTRA_HEADER_BYTES = 4;
const UINT64_BYTES = 8;
const UTF8_NAME_FLAG = 0x800;
const ZIP64_EXTRA_ID = 1;
const ZIP64_ENTRY_FIELDS = ['originalSize', 'size', 'headerOffset'] as const;
const LOCAL_SIGNATURE = 0x04034b50;
const ZIP64_END_BYTES = 56;
const ZIP64_LOCATOR_BYTES = 20;
const ZIP64_RECORD_PREFIX_BYTES = 12;
const END_SIGNATURE = 0x06054b50;
const DIRECTORY_SIGNATURE = 0x02014b50;
const ZIP64_END_SIGNATURE = 0x06064b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const WORD_SENTINEL = 0xffff;
const DWORD_SENTINEL = 0xffffffff;

/** Reads central-directory-owned members only after validating the complete archive directory. */
export function readWheelArchiveEntries(
  bytes: Uint8Array<ArrayBuffer>,
  maxEntries: number,
  readEntry: (entry: WheelArchiveEntry) => void
): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = readEndOffset(view);
  const directory = readDirectory(view, end);
  if (directory.entries > maxEntries) {
    refuseEntryLimit(maxEntries);
  }
  if (directory.start > directory.trailer || directory.length !== directory.trailer - directory.start) {
    refuseDirectory('The ZIP directory does not account for all bytes before its end records.');
  }
  checkDirectoryEntries(view, directory, maxEntries);
  let offset = directory.start;
  for (let index = 0; index < directory.entries; index += 1) {
    const nameBytes = view.getUint16(offset + 28, ZIP_IS_LITTLE_ENDIAN);
    const extraBytes = view.getUint16(offset + 30, ZIP_IS_LITTLE_ENDIAN);
    const commentBytes = view.getUint16(offset + 32, ZIP_IS_LITTLE_ENDIAN);
    const nameStart = offset + DIRECTORY_ENTRY_BYTES;
    const extraStart = nameStart + nameBytes;
    const fields = readEntryFields(view, offset, extraStart, extraStart + extraBytes);
    const isLatin1 = (view.getUint16(offset + 8, ZIP_IS_LITTLE_ENDIAN) & UTF8_NAME_FLAG) === 0;
    readEntry({
      name: strFromU8(bytes.subarray(nameStart, extraStart), isLatin1),
      compression: view.getUint16(offset + 10, ZIP_IS_LITTLE_ENDIAN),
      size: fields.size,
      originalSize: fields.originalSize,
      dataOffset: readDataOffset(view, fields, directory.start)
    });
    offset = extraStart + extraBytes + commentBytes;
  }
}

/*
 * Helpers.
 */

function readEndOffset(view: DataView<ArrayBuffer>): number {
  const first = Math.max(0, view.byteLength - END_BYTES - WORD_SENTINEL);
  for (let offset = view.byteLength - END_BYTES; offset >= first; offset -= 1) {
    if (view.getUint32(offset, ZIP_IS_LITTLE_ENDIAN) !== END_SIGNATURE) {
      continue;
    }
    const commentLength = view.getUint16(offset + 20, ZIP_IS_LITTLE_ENDIAN);
    if (offset + END_BYTES + commentLength !== view.byteLength) {
      refuseDirectory('The ZIP end record has an inconsistent comment length.');
    }
    return offset;
  }
  return refuseDirectory('The ZIP end record is missing.');
}

function readDirectory(view: DataView<ArrayBuffer>, end: number): Directory {
  if (
    view.getUint16(end + 4, ZIP_IS_LITTLE_ENDIAN) !== 0 ||
    view.getUint16(end + 6, ZIP_IS_LITTLE_ENDIAN) !== 0
  ) {
    refuseDirectory('A Python wheel must be one ZIP disk.');
  }
  const entries = view.getUint16(end + 8, ZIP_IS_LITTLE_ENDIAN);
  if (entries !== view.getUint16(end + 10, ZIP_IS_LITTLE_ENDIAN)) {
    refuseDirectory('The ZIP directory entry counts disagree.');
  }
  const length = view.getUint32(end + 12, ZIP_IS_LITTLE_ENDIAN);
  const start = view.getUint32(end + 16, ZIP_IS_LITTLE_ENDIAN);
  const locator = end - ZIP64_LOCATOR_BYTES;
  if (locator >= 0 && view.getUint32(locator, ZIP_IS_LITTLE_ENDIAN) === ZIP64_LOCATOR_SIGNATURE) {
    const directory = readZip64Directory(view, locator);
    checkSupersededField(entries, directory.entries, WORD_SENTINEL);
    checkSupersededField(length, directory.length, DWORD_SENTINEL);
    checkSupersededField(start, directory.start, DWORD_SENTINEL);
    return directory;
  }
  if (entries === WORD_SENTINEL || length === DWORD_SENTINEL || start === DWORD_SENTINEL) {
    refuseDirectory('The ZIP64 directory end record is missing.');
  }
  return {start, length, entries, trailer: end};
}

function readZip64Directory(view: DataView<ArrayBuffer>, locator: number): Directory {
  const end = readZip64EndOffset(view, locator);
  if (
    view.getUint32(end + 16, ZIP_IS_LITTLE_ENDIAN) !== 0 ||
    view.getUint32(end + 20, ZIP_IS_LITTLE_ENDIAN) !== 0
  ) {
    refuseDirectory('A Python wheel must be one ZIP64 disk.');
  }
  const entries = readSafeUint64(view, end + 24);
  if (entries !== readSafeUint64(view, end + 32)) {
    refuseDirectory('The ZIP64 directory entry counts disagree.');
  }
  return {
    start: readSafeUint64(view, end + 48),
    length: readSafeUint64(view, end + 40),
    entries,
    trailer: end
  };
}

function readZip64EndOffset(view: DataView<ArrayBuffer>, locator: number): number {
  if (
    view.getUint32(locator + 4, ZIP_IS_LITTLE_ENDIAN) !== 0 ||
    view.getUint32(locator + 16, ZIP_IS_LITTLE_ENDIAN) !== 1
  ) {
    refuseDirectory('A Python wheel must be one ZIP64 disk.');
  }
  const end = readSafeUint64(view, locator + 8);
  if (end > locator - ZIP64_END_BYTES || view.getUint32(end, ZIP_IS_LITTLE_ENDIAN) !== ZIP64_END_SIGNATURE) {
    refuseDirectory('The ZIP64 directory end record is invalid.');
  }
  const bodyLength = readSafeUint64(view, end + 4);
  if (
    bodyLength < ZIP64_END_BYTES - ZIP64_RECORD_PREFIX_BYTES ||
    bodyLength !== locator - end - ZIP64_RECORD_PREFIX_BYTES
  ) {
    refuseDirectory('The ZIP64 directory end record has an inconsistent size.');
  }
  return end;
}

function readSafeUint64(view: DataView<ArrayBuffer>, offset: number): number {
  const value = view.getBigUint64(offset, ZIP_IS_LITTLE_ENDIAN);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    refuseDirectory('The ZIP64 directory field is outside the supported integer range.');
  }
  return Number(value);
}

function checkSupersededField(value: number, actual: number, sentinel: number): void {
  if (value !== sentinel && value !== actual) {
    refuseDirectory('The ZIP and ZIP64 directory records disagree.');
  }
}

function checkDirectoryEntries(view: DataView<ArrayBuffer>, directory: Directory, maxEntries: number): void {
  const end = directory.trailer;
  let offset = directory.start;
  let count = 0;
  while (offset < end) {
    if (
      offset > end - DIRECTORY_ENTRY_BYTES ||
      view.getUint32(offset, ZIP_IS_LITTLE_ENDIAN) !== DIRECTORY_SIGNATURE
    ) {
      refuseDirectory('The ZIP directory contains an incomplete or invalid entry.');
    }
    const nameBytes = view.getUint16(offset + 28, ZIP_IS_LITTLE_ENDIAN);
    const extraBytes = view.getUint16(offset + 30, ZIP_IS_LITTLE_ENDIAN);
    const commentBytes = view.getUint16(offset + 32, ZIP_IS_LITTLE_ENDIAN);
    offset += DIRECTORY_ENTRY_BYTES + nameBytes + extraBytes + commentBytes;
    if (offset > end) {
      refuseDirectory('A ZIP directory entry extends beyond the directory.');
    }
    count += 1;
    if (count > maxEntries) {
      refuseEntryLimit(maxEntries);
    }
  }
  if (count !== directory.entries) {
    refuseDirectory('The ZIP end record does not match the complete directory entry count.');
  }
}

function readEntryFields(
  view: DataView<ArrayBuffer>,
  offset: number,
  extraStart: number,
  extraEnd: number
): EntryFields {
  const fields = {
    size: view.getUint32(offset + 20, ZIP_IS_LITTLE_ENDIAN),
    originalSize: view.getUint32(offset + 24, ZIP_IS_LITTLE_ENDIAN),
    headerOffset: view.getUint32(offset + 42, ZIP_IS_LITTLE_ENDIAN)
  };
  if (
    fields.size === DWORD_SENTINEL ||
    fields.originalSize === DWORD_SENTINEL ||
    fields.headerOffset === DWORD_SENTINEL
  ) {
    readZip64Extra(view, extraStart, extraEnd, fields);
  }
  return fields;
}

/** @sideEffect Resolves only sentinel fields from this entry's ZIP64 extra record. */
function readZip64Extra(view: DataView<ArrayBuffer>, start: number, end: number, fields: EntryFields): void {
  let offset = start;
  while (offset < end) {
    if (offset > end - EXTRA_HEADER_BYTES) {
      refuseDirectory('A ZIP extra record is incomplete.');
    }
    const kind = view.getUint16(offset, ZIP_IS_LITTLE_ENDIAN);
    const length = view.getUint16(offset + 2, ZIP_IS_LITTLE_ENDIAN);
    offset += EXTRA_HEADER_BYTES;
    if (length > end - offset) {
      refuseDirectory('A ZIP extra record extends beyond its entry.');
    }
    if (kind === ZIP64_EXTRA_ID) {
      fillZip64EntryFields(view, offset, offset + length, fields);
      return;
    }
    offset += length;
  }
  refuseDirectory('The ZIP64 entry size record is missing.');
}

/** @sideEffect Replaces each sentinel in the order required by the ZIP64 record. */
function fillZip64EntryFields(
  view: DataView<ArrayBuffer>,
  start: number,
  end: number,
  fields: EntryFields
): void {
  let offset = start;
  for (const field of ZIP64_ENTRY_FIELDS) {
    if (fields[field] !== DWORD_SENTINEL) {
      continue;
    }
    if (offset > end - UINT64_BYTES) {
      refuseDirectory('A ZIP64 entry size record is incomplete.');
    }
    fields[field] = readSafeUint64(view, offset);
    offset += UINT64_BYTES;
  }
}

function readDataOffset(view: DataView<ArrayBuffer>, fields: EntryFields, directoryStart: number): number {
  const offset = fields.headerOffset;
  if (
    offset > directoryStart - LOCAL_HEADER_BYTES ||
    view.getUint32(offset, ZIP_IS_LITTLE_ENDIAN) !== LOCAL_SIGNATURE
  ) {
    return refuseDirectory('The ZIP entry has an invalid local header.');
  }
  const nameBytes = view.getUint16(offset + 26, ZIP_IS_LITTLE_ENDIAN);
  const extraBytes = view.getUint16(offset + 28, ZIP_IS_LITTLE_ENDIAN);
  const dataOffset = offset + LOCAL_HEADER_BYTES + nameBytes + extraBytes;
  if (dataOffset > directoryStart || fields.size > directoryStart - dataOffset) {
    return refuseDirectory('The ZIP member extends beyond the archive data.');
  }
  return dataOffset;
}

function refuseEntryLimit(maxEntries: number): never {
  throw new PythonPackageError('source-limit', `A Python wheel is limited to ${maxEntries} archive entries.`);
}

function refuseDirectory(message: string): never {
  throw new PythonPackageError('invalid-wheel', message);
}
