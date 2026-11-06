import {describe, expect, test} from 'vite-plus/test';

import {createCellFace} from '#/sandbox/cellFace.ts';

/*
 * Tests.
 */

describe('createCellFace', () => {
  test('refuses a face asked for after the body ended, which would never reach the page', () => {
    const face = createCellFace();

    face.end();

    expect(() => face.claim('chart', undefined)).toThrow("Call it at the cell's top level");
  });
});
