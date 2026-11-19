import {LIBRARY_NODES} from '@typerionlabs/library';
import {expect, test} from 'vite-plus/test';

import {listNamedNotebooks} from '#/namedNotebooks.ts';

/*
 * Tests.
 */

test('no names list every notebook and no constants set', () => {
  expect(listNamedNotebooks([])).toEqual(LIBRARY_NODES.filter(node => node.kind === 'notebook'));
});

test('names list only those notebooks', () => {
  expect(listNamedNotebooks(['forecast', 'stars']).map(node => node.name)).toEqual(['stars', 'forecast']);
});

test('a name the library lacks fails, even beside one it holds', () => {
  expect(() => listNamedNotebooks(['stars', 'starz'])).toThrow('The library holds no notebook named starz.');
});
