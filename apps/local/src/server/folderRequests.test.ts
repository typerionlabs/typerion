import {expect, test} from 'vitest';

import {findRefusal} from '#/server/folderRequests.ts';

/*
 * Constants.
 */

const APP_ORIGIN = 'http://127.0.0.1:5280';

const URL_PATH = `${APP_ORIGIN}/api/folder/notebooks`;

/*
 * Tests.
 */

test.each([
  ['the page reading', 'GET', {host: '127.0.0.1:5280', 'sec-fetch-site': 'same-origin'}],
  ['the page saving', 'POST', {host: '127.0.0.1:5280', origin: APP_ORIGIN, 'sec-fetch-site': 'same-origin'}]
])('lets %s through', (_case, method, headers) => {
  expect(findRefusal(new Request(URL_PATH, {method, headers}), 'request', APP_ORIGIN)).toBeUndefined();
});

test.each([
  ['a name pointed at this machine, as DNS rebinding does', 'GET', {host: 'rebound.example:5280'}],
  ['another port', 'GET', {host: '127.0.0.1:5281'}],
  ['another site’s page', 'POST', {host: '127.0.0.1:5280', origin: 'https://example.com'}],
  ['a sandbox', 'GET', {host: '127.0.0.1:5280', origin: 'http://abc.localhost:5281'}],
  ['a write that names no origin', 'POST', {host: '127.0.0.1:5280'}],
  ['a cross-site read', 'GET', {host: '127.0.0.1:5280', 'sec-fetch-site': 'cross-site'}]
])('refuses %s', (_case, method, headers) => {
  expect(findRefusal(new Request(URL_PATH, {method, headers}), 'request', APP_ORIGIN)).toBeDefined();
});

test('renders the folder into a page reached by a link from elsewhere, which a read from another site may not reach', () => {
  const navigation = new Request(`${APP_ORIGIN}/`, {
    headers: {host: '127.0.0.1:5280', 'sec-fetch-site': 'cross-site'}
  });
  expect(findRefusal(navigation, 'page', APP_ORIGIN)).toBeUndefined();
  expect(findRefusal(navigation, 'request', APP_ORIGIN)).toBeDefined();
});

test('refuses everything when the app serves no folder', () => {
  expect(
    findRefusal(new Request(URL_PATH, {headers: {host: '127.0.0.1:5280'}}), 'page', undefined)
  ).toBeDefined();
});
