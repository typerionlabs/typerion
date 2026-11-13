import {expect, test} from 'vite-plus/test';

import {LIBRARY_ADDRESSES} from '#/addresses.ts';
import {LIBRARY_NODES} from '#/notebookCatalog.ts';

test('the light addresses include every catalogue identity exactly once', () => {
  const addresses = LIBRARY_ADDRESSES.map(({workspace, name}) => `${workspace}/${name}`);
  const catalogue = LIBRARY_NODES.map(({workspace, name}) => `${workspace}/${name}`);

  expect(addresses.toSorted()).toEqual(catalogue.toSorted());
  expect(new Set(addresses).size).toBe(addresses.length);
});
