import {computeTextSha256} from '@typerionlabs/format/hash';
import {describe, expect, test} from 'vite-plus/test';

import {readRecordedFigure} from '#/lib/recordedFigure.ts';

/*
 * Constants.
 */

const FIGURE = {kind: 'svg', markup: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'} as const;

/*
 * Tests.
 */

describe('a recorded figure file', () => {
  test('reads as its figure when its text is the file its hash names', async () => {
    const json = JSON.stringify(FIGURE);

    expect(await readRecordedFigure(await computeTextSha256(json), json)).toEqual(FIGURE);
  });

  test.each([
    ['another file', JSON.stringify({...FIGURE, markup: '<svg></svg>'}), /SHA-256 mismatch/],
    ['no text', undefined, /length limit/]
  ])('refuses %s in its place', async (_name, json, message) => {
    const hash = await computeTextSha256(JSON.stringify(FIGURE));

    await expect(readRecordedFigure(hash, json)).rejects.toThrow(message);
  });

  test('refuses a file that holds no recorded figure', async () => {
    const json = JSON.stringify({kind: 'svg', markup: '', chartId: 1});

    await expect(readRecordedFigure(await computeTextSha256(json), json)).rejects.toThrow(
      /Invalid recorded figure asset/
    );
  });
});
