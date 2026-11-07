import {expect, test} from 'vitest';

import {routeAppRequest} from '#/server/loopback.ts';

/*
 * Constants.
 */

const APP_PORT = 5280;

const TAILNET_HOSTNAME = 'mac.tail1234.ts.net';

/*
 * Tests.
 */

test('the app serves requests under 127.0.0.1 at its own port', () => {
  expect(routeAppRequest(`127.0.0.1:${APP_PORT}`, '/', APP_PORT, undefined)).toEqual({kind: 'serve'});
});

test('an app on port 80 serves a host that names no port', () => {
  expect(routeAppRequest('127.0.0.1', '/', 80, undefined)).toEqual({kind: 'serve'});
});

test('localhost and [::1] go to 127.0.0.1 at the same path, where the drafts are', () => {
  for (const host of [`localhost:${APP_PORT}`, `[::1]:${APP_PORT}`]) {
    expect(routeAppRequest(host, '/drafts/abc/edit?x=1', APP_PORT, undefined)).toEqual({
      kind: 'redirect',
      location: `http://127.0.0.1:${APP_PORT}/drafts/abc/edit?x=1`
    });
  }
});

test('any other name, port or a missing host is refused, so a page elsewhere never reaches the app', () => {
  for (const host of [
    `evil.example:${APP_PORT}`,
    `abc.localhost:${APP_PORT}`,
    `abc.${TAILNET_HOSTNAME}:${APP_PORT}`,
    `${TAILNET_HOSTNAME}:1`,
    `100.64.0.1:${APP_PORT}`,
    '127.0.0.1:1',
    undefined
  ]) {
    expect(routeAppRequest(host, '/', APP_PORT, undefined)).toEqual({kind: 'refuse'});
  }
});

test("the tailnet's name is served only while the tailnet is", () => {
  expect(routeAppRequest(`${TAILNET_HOSTNAME}:${APP_PORT}`, '/', APP_PORT, TAILNET_HOSTNAME)).toEqual({
    kind: 'serve'
  });
  expect(routeAppRequest(`${TAILNET_HOSTNAME}:${APP_PORT}`, '/', APP_PORT, undefined)).toEqual({
    kind: 'refuse'
  });
});

test('a whole URL as the request target is malformed, never redirected', () => {
  expect(routeAppRequest(`localhost:${APP_PORT}`, 'http://evil.example/x', APP_PORT, undefined)).toEqual({
    kind: 'malformed'
  });
});
