import {expect, test} from 'vitest';

import {computeTailnetUrl, formatServerRows} from '#/tailnet/tailnetSummary.ts';

/*
 * Tests.
 */

test('each shown server prints its loopback and tailnet addresses, its labels lined up', () => {
  const tailnetUrl = computeTailnetUrl('mac.tail1234.ts.net', 'https');
  const rows = formatServerRows(
    [
      {port: 5380, shown: {label: 'App', path: '/'}},
      {port: 5381},
      {port: 6006, shown: {label: 'Storybook', path: '/'}}
    ],
    tailnetUrl
  );
  expect(rows).toBe(
    [
      '  App        http://127.0.0.1:5380/  ·  https://mac.tail1234.ts.net:5380/',
      '  Storybook  http://127.0.0.1:6006/  ·  https://mac.tail1234.ts.net:6006/'
    ].join('\n')
  );
});
