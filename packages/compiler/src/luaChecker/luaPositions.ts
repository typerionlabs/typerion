/*
 * Helpers.
 */

function utf8Width(codePoint: number): number {
  if (codePoint <= 0x7f) {
    return 1;
  }
  if (codePoint <= 0x7ff) {
    return 2;
  }
  if (codePoint <= 0xffff) {
    return 3;
  }
  return 4;
}

/** Maps absolute UTF-8 byte offsets and UTF-16 offsets for one source revision. */
export function createLuaPositionMap(source: string): {
  readonly byteToOffset: (byte: number) => number | undefined;
  readonly offsetToByte: (offset: number) => number | undefined;
} {
  const bytesToOffsets: (number | undefined)[] = [0];
  const offsetsToBytes: (number | undefined)[] = [0];
  // Accumulate both maps in one pass over the source.
  let byte = 0;
  let offset = 0;
  for (const character of source) {
    byte += utf8Width(character.codePointAt(0)!);
    offset += character.length;
    bytesToOffsets[byte] = offset;
    offsetsToBytes[offset] = byte;
  }

  return {
    byteToOffset: position =>
      Number.isInteger(position) && position >= 0 ? bytesToOffsets[position] : undefined,
    offsetToByte: position =>
      Number.isInteger(position) && position >= 0 ? offsetsToBytes[position] : undefined
  };
}
