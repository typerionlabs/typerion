import {expect, test} from 'vitest';

import {readCatalogDestination} from '#/catalogNavigation.ts';

/*
 * Tests.
 */

test.each([
  ['articles', 'examples', 'articles'],
  ['start-here', 'learn', 'languages'],
  ['start', 'learn', 'languages'],
  ['languages', 'learn', 'languages'],
  ['cells', 'learn', 'cells'],
  ['packages', 'learn', 'packages'],
  ['chart-types', 'learn', 'chart-types'],
  ['web', 'learn', 'web'],
  ['constants', 'constants', 'constants']
])('a bookmark to #%s retains its section in %s', (anchor, tab, hash) => {
  expect(readCatalogDestination(`#${anchor}`)).toEqual({tab, hash});
});

test.each(['', '#unrelated', '#constructor', '#toString'])(
  'an unrelated anchor %s does not select a tab',
  hash => {
    expect(readCatalogDestination(hash)).toBeUndefined();
  }
);
