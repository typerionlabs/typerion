import {describe, expect, it} from 'vite-plus/test';

import {
  computeOffset,
  computePosition,
  computeWordStart,
  readIdentifier,
  readWordAt
} from '#/sourcePositions.ts';

/*
 * Constants.
 */

/** A leading line break, and an astral character, which is two UTF-16 units, before code on its line. */
const SOURCE = "\nconst label = '🛰';\nlabel.toF";

/*
 * Tests.
 */

describe('computePosition and computeOffset', () => {
  it('round-trip every offset, the start and the end among them', () => {
    const offsets = Array.from({length: SOURCE.length + 1}, (_, offset) => offset);

    expect(offsets.map(offset => computeOffset(SOURCE, computePosition(SOURCE, offset)))).toEqual(offsets);
  });

  it('count characters in UTF-16 units from the start of the line', () => {
    expect(computePosition(SOURCE, SOURCE.indexOf("';"))).toEqual({line: 1, character: 17});
  });

  it('clamp a position past its line, or past the source, and an offset past the source', () => {
    expect(computeOffset(SOURCE, {line: 1, character: 999})).toBe(SOURCE.lastIndexOf('\n'));
    expect(computeOffset(SOURCE, {line: 99, character: 0})).toBe(SOURCE.lastIndexOf('\n') + 1);
    expect(computePosition(SOURCE, 999)).toEqual({line: 2, character: 'label.toF'.length});
  });
});

describe('readIdentifier', () => {
  it('reads a whole name, and nothing for a selection that is more or less than one', () => {
    const range = (from: number, to: number) => ({
      start: computePosition(SOURCE, from),
      end: computePosition(SOURCE, to)
    });
    const at = SOURCE.indexOf('label');

    expect(readIdentifier(SOURCE, range(at, at + 'label'.length))).toBe('label');
    expect(readIdentifier(SOURCE, range(at, at + 'label ='.length))).toBeUndefined();
  });
});

describe('computeWordStart and readWordAt', () => {
  it('read a name of any script as one word, up to the cursor or around it', () => {
    const source = 'const größe = 1; größ';

    expect(computeWordStart(source, source.length)).toBe(source.length - 'größ'.length);
    expect(readWordAt(source, 'const gr'.length)).toBe('größe');
    expect(readWordAt(source, 'const größe '.length)).toBeUndefined();
  });
});
