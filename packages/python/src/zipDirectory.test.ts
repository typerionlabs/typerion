import {expect, it} from 'vite-plus/test';

import {readWheelArchiveEntries} from '#/zipDirectory.ts';

const MAX_ARCHIVE_ENTRIES = 5_000;
const ZIP_IS_LITTLE_ENDIAN = true;
const ZIP64_END_BYTES = 56;
const ZIP64_LOCATOR_BYTES = 20;
const ZIP_END_BYTES = 22;
const ZIP64_BODY_BYTES = 44n;
const ZIP64_VERSION = 45;
const ZIP64_END_SIGNATURE = 0x06064b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP_END_SIGNATURE = 0x06054b50;
const ZIP_WORD_SENTINEL = 0xffff;
const ZIP_DWORD_SENTINEL = 0xffffffff;

it('refuses an unsafe ZIP64 record pointer before numeric truncation or buffer access', () => {
  const bytes = emptyZip64();
  readWheelArchiveEntries(bytes, MAX_ARCHIVE_ENTRIES, refuseUnexpectedEntry);
  const view = new DataView(bytes.buffer);
  view.setBigUint64(ZIP64_END_BYTES + 8, BigInt(Number.MAX_SAFE_INTEGER) + 1n, ZIP_IS_LITTLE_ENDIAN);

  expect(() => readWheelArchiveEntries(bytes, MAX_ARCHIVE_ENTRIES, refuseUnexpectedEntry)).toThrow(
    expect.objectContaining({code: 'invalid-wheel'})
  );
});

it('refuses a ZIP64 end record that overlaps its locator', () => {
  const bytes = emptyZip64();
  readWheelArchiveEntries(bytes, MAX_ARCHIVE_ENTRIES, refuseUnexpectedEntry);
  new DataView(bytes.buffer).setBigUint64(4, ZIP64_BODY_BYTES + 1n, ZIP_IS_LITTLE_ENDIAN);

  expect(() => readWheelArchiveEntries(bytes, MAX_ARCHIVE_ENTRIES, refuseUnexpectedEntry)).toThrow(
    expect.objectContaining({code: 'invalid-wheel'})
  );
});

it('refuses conflicting ordinary and ZIP64 directory claims', () => {
  const bytes = emptyZip64();
  readWheelArchiveEntries(bytes, MAX_ARCHIVE_ENTRIES, refuseUnexpectedEntry);
  const view = new DataView(bytes.buffer);
  const end = ZIP64_END_BYTES + ZIP64_LOCATOR_BYTES;
  view.setUint16(end + 8, 1, ZIP_IS_LITTLE_ENDIAN);
  view.setUint16(end + 10, 1, ZIP_IS_LITTLE_ENDIAN);

  expect(() => readWheelArchiveEntries(bytes, MAX_ARCHIVE_ENTRIES, refuseUnexpectedEntry)).toThrow(
    expect.objectContaining({code: 'invalid-wheel'})
  );
});

function emptyZip64(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(ZIP64_END_BYTES + ZIP64_LOCATOR_BYTES + ZIP_END_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, ZIP64_END_SIGNATURE, ZIP_IS_LITTLE_ENDIAN);
  view.setBigUint64(4, ZIP64_BODY_BYTES, ZIP_IS_LITTLE_ENDIAN);
  view.setUint16(12, ZIP64_VERSION, ZIP_IS_LITTLE_ENDIAN);
  view.setUint16(14, ZIP64_VERSION, ZIP_IS_LITTLE_ENDIAN);
  const locator = ZIP64_END_BYTES;
  view.setUint32(locator, ZIP64_LOCATOR_SIGNATURE, ZIP_IS_LITTLE_ENDIAN);
  view.setUint32(locator + 16, 1, ZIP_IS_LITTLE_ENDIAN);
  const end = locator + ZIP64_LOCATOR_BYTES;
  view.setUint32(end, ZIP_END_SIGNATURE, ZIP_IS_LITTLE_ENDIAN);
  view.setUint16(end + 8, ZIP_WORD_SENTINEL, ZIP_IS_LITTLE_ENDIAN);
  view.setUint16(end + 10, ZIP_WORD_SENTINEL, ZIP_IS_LITTLE_ENDIAN);
  view.setUint32(end + 12, ZIP_DWORD_SENTINEL, ZIP_IS_LITTLE_ENDIAN);
  view.setUint32(end + 16, ZIP_DWORD_SENTINEL, ZIP_IS_LITTLE_ENDIAN);
  return bytes;
}

function refuseUnexpectedEntry(): never {
  throw new Error('The empty ZIP fixture unexpectedly contains a member.');
}
