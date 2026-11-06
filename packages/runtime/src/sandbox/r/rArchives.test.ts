import {describe, expect, test} from 'vite-plus/test';

import {readVfsIndex} from '#/sandbox/r/rArchives.ts';

/*
 * Constants.
 */

const TAR_BLOCK = 512;

const INDEX = {files: [{filename: '/DESCRIPTION', start: 512, end: 600}]};

/*
 * Tests.
 */

describe('readVfsIndex', () => {
  test("reads a build's index from the hint at its end, or from its index entry", () => {
    expect(readVfsIndex(writeHintedTar())).toEqual(INDEX);
    expect(readVfsIndex(writeIndexedTar())).toEqual(INDEX);
    expect(readVfsIndex(new Uint8Array(TAR_BLOCK * 2))).toBeUndefined();
  });
});

/*
 * Helpers.
 */

/** A tar whose index sits at its second block, with the hint webR's builds end with. */
function writeHintedTar(): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(INDEX));
  const tar = new Uint8Array(TAR_BLOCK * 4);
  tar.set(json, TAR_BLOCK);
  const hint = new DataView(tar.buffer, tar.byteLength - 16);
  hint.setInt32(0, 2003133010);
  hint.setInt32(8, 1);
  hint.setInt32(12, json.byteLength);
  return tar;
}

/** A tar of one file first, and then the index as its `.vfs-index.json` entry, with no hint. */
function writeIndexedTar(): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(INDEX));
  const tar = new Uint8Array(TAR_BLOCK * 6);
  tar.set(writeHeader('DESCRIPTION', 10), 0);
  tar.set(writeHeader('.vfs-index.json', json.byteLength), TAR_BLOCK * 2);
  tar.set(json, TAR_BLOCK * 3);
  return tar;
}

function writeHeader(name: string, size: number): Uint8Array {
  const header = new Uint8Array(TAR_BLOCK);
  header.set(new TextEncoder().encode(name), 0);
  header.set(new TextEncoder().encode(`${size.toString(8).padStart(11, '0')}\0`), 124);
  header.set(new TextEncoder().encode('0'), 156);
  return header;
}
