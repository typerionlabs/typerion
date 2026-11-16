import {expect, test} from 'vitest';

import {computeSizingCss} from '#/RecordedHeight.tsx';

/*
 * Tests.
 */

test('a sizing becomes one rule per piece, each later piece taking over from its own width', () => {
  const css = computeSizingCss(
    [
      {fromWidth: 0, height: 200, slope: 0},
      {fromWidth: 480, height: 200, slope: 0.5}
    ],
    '[data-recorded-height="sky:display"]'
  );

  expect(css).toBe(
    '[data-recorded-height="sky:display"]{height:round(up, calc(200px + 0 * (100cqw - 0px)), 1px)}' +
      '@container (min-width: 480px){[data-recorded-height="sky:display"]' +
      '{height:round(up, calc(200px + 0.5 * (100cqw - 480px)), 1px)}}'
  );
});
