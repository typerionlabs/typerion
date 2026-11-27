import {expect, test} from 'vite-plus/test';

import {describeMissingHtmlView} from '#/cells/viewHints.ts';

/*
 * Tests.
 */

test('names the missing HTML view and its editor action without file-format details', () => {
  expect(describeMissingHtmlView('caption')).toBe(
    '`caption` needs an HTML view. Choose Add HTML view, then run the cell.'
  );
});
