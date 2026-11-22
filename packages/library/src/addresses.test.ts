import {expect, test} from 'vite-plus/test';

import {LIBRARY_ADDRESSES} from '#/addresses.ts';
import {LIBRARY_NODES} from '#/notebookCatalog.ts';

test('the light addresses include every catalog identity exactly once', () => {
  const addresses = LIBRARY_ADDRESSES.map(({workspace, name}) => `${workspace}/${name}`);
  const catalog = LIBRARY_NODES.map(({workspace, name}) => `${workspace}/${name}`);

  expect(addresses.toSorted()).toEqual(catalog.toSorted());
  expect(new Set(addresses).size).toBe(addresses.length);
});
