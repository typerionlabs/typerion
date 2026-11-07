import {expect, test} from 'vitest';

import {readStorybookRefs} from '#/refs.ts';

/*
 * Constants.
 */

const SETTING = 'TYPERION_STORYBOOK_REFS';

const REFS = {
  ui: {title: 'UI', url: 'http://127.0.0.1:6006'},
  editor: {title: 'Editor', url: 'https://mac.tail1234.ts.net:6007'}
};

/*
 * Tests.
 */

test('the refs read as the launcher names them', () => {
  expect(readStorybookRefs({[SETTING]: JSON.stringify(REFS)})).toEqual(REFS);
});

test('no refs throws, saying how to start it', () => {
  expect(() => readStorybookRefs({})).toThrow('bun run storybook');
});

test('refs that are not JSON, empty, or name a page rather than an origin throw, naming the variable', () => {
  for (const setting of [
    'not json',
    '{}',
    JSON.stringify({ui: {title: 'UI', url: 'http://127.0.0.1:6006/'}}),
    JSON.stringify({ui: {title: 'UI', url: 'ftp://127.0.0.1:6006'}}),
    JSON.stringify({UI: {title: 'UI', url: 'http://127.0.0.1:6006'}}),
    JSON.stringify({ui: {title: '', url: 'http://127.0.0.1:6006'}}),
    JSON.stringify({ui: {title: 'UI', url: 'http://127.0.0.1:6006', extra: true}})
  ]) {
    expect(() => readStorybookRefs({[SETTING]: setting}), setting).toThrow(SETTING);
  }
});
