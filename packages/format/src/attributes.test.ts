import {describe, expect, it} from 'vite-plus/test';

import {claimCellName, readBraces, readFenceInfo, readReadParts} from '#/attributes.ts';

/*
 * Constants.
 */

const LINE = 7;

const MEGABYTE = 1_000_000;

/**
 * A megabyte parses in milliseconds when linear. A quadratic or backtracking
 * regression takes minutes, so this catches blowups without failing under
 * shared CPU load.
 */
const CATASTROPHIC_MS = 3000;

/*
 * Tests.
 */

describe('readBraces', () => {
  it('reads an id, classes and both attribute forms', () => {
    expect(readBraces('#cell .a .b key="two words" bare=value')).toEqual({
      id: 'cell',
      classes: ['a', 'b'],
      attributes: [
        ['key', 'two words'],
        ['bare', 'value']
      ]
    });
  });

  it('takes the first of two ids', () => {
    expect(readBraces('#one #two').id).toBe('one');
  });

  it('unescapes a quote and a backslash inside a quoted value', () => {
    expect(readBraces(String.raw`note="say \"hi\" \\ done"`).attributes).toEqual([
      ['note', String.raw`say "hi" \ done`]
    ]);
  });

  it('keeps an empty quoted value', () => {
    expect(readBraces('read=""').attributes).toEqual([['read', '']]);
  });

  it('keeps a brace and an equals sign inside quotes', () => {
    expect(readBraces('expr="a=b}c"').attributes).toEqual([['expr', 'a=b}c']]);
  });

  it('ignores text that is no attribute', () => {
    expect(readBraces('stray ! words')).toEqual({id: undefined, classes: [], attributes: []});
  });

  it('reads an unterminated quote as no attribute', () => {
    expect(readBraces('key="open').attributes).toEqual([]);
  });

  it('scans a megabyte-long word in linear time', {tags: ['@timing']}, () => {
    expect(computeMilliseconds(() => readBraces('a'.repeat(MEGABYTE)))).toBeLessThan(CATASTROPHIC_MS);
  });
});

describe('readFenceInfo', () => {
  it('reads extra words before the braces as prose with no attributes', () => {
    expect(readFenceInfo('ts foo {#a}')).toEqual({
      tag: '',
      braces: {id: undefined, classes: [], attributes: []}
    });
  });

  it('reads an unclosed brace as prose', () => {
    expect(readFenceInfo('ts {#a')).toMatchObject({tag: '', braces: {id: undefined}});
  });

  it('scans a megabyte of spaces between words in linear time', {tags: ['@timing']}, () => {
    const info = `ts${' '.repeat(MEGABYTE)}x`;
    expect(computeMilliseconds(() => readFenceInfo(info))).toBeLessThan(CATASTROPHIC_MS);
  });
});

describe('claimCellName', () => {
  it.each(['', 'Intro', '2fast', '-lead', 'under_score', 'sp ace', 'é'])('refuses %j', name => {
    expect(() => claimCellName(new Set(), name, LINE)).toThrow(
      expect.objectContaining({code: 'invalid-cell-name', line: LINE})
    );
  });
});

describe('readReadParts', () => {
  it('reads an empty value as no parts', () => {
    expect(readReadParts([['read', '']], LINE)).toEqual([]);
  });

  it('uses the first of a repeated attribute', () => {
    expect(
      readReadParts(
        [
          ['read', 'code'],
          ['read', 'output']
        ],
        LINE
      )
    ).toEqual(['code']);
  });

  it.each(['code  output', 'code,output'])('refuses %j as an empty or joined part', value => {
    expect(() => readReadParts([['read', value]], LINE)).toThrow(
      expect.objectContaining({code: 'invalid-read-part'})
    );
  });
});

/*
 * Helpers.
 */

function computeMilliseconds(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}
