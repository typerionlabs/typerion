import {createServer} from 'node:http';
import type {Server} from 'node:http';
import type {AddressInfo} from 'node:net';

import {afterEach, expect, test, vi} from 'vitest';

import {serveAppRequest} from '#/server/builtApp.ts';

/*
 * Constants.
 */

const opened: {server: Server | undefined; controller: AbortController | undefined} = {
  server: undefined,
  controller: undefined
};

/*
 * Tests.
 */

afterEach(async () => {
  opened.controller?.abort();
  vi.restoreAllMocks();
  const server = opened.server;
  server?.closeAllConnections();
  await new Promise(resolve => (server === undefined ? resolve(undefined) : server.close(resolve)));
});

test('logs nothing when the page leaves an open event stream', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const answered = await serveOne(async () => new Response(new ReadableStream({start: () => undefined})));
  const request = fetch(answered.url, {signal: answered.signal}).catch(() => undefined);
  await answered.hasStarted;
  answered.abort();
  await request;
  await answered.settled;
  expect(logged).not.toHaveBeenCalled();
});

test('still logs a render that fails, and answers a server error', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const answered = await serveOne(async () => {
    throw new Error('render broke');
  });
  const response = await fetch(answered.url);
  await answered.settled;
  expect(response.status).toBe(500);
  expect(logged).toHaveBeenCalledOnce();
});

/*
 * Helpers.
 */

async function serveOne(render: () => Promise<Response>) {
  const controller = new AbortController();
  opened.controller = controller;
  let started: () => void = () => undefined;
  const hasStarted = new Promise<void>(resolve => (started = resolve));
  let settle: () => void = () => undefined;
  const settled = new Promise<void>(resolve => (settle = resolve));
  const server = createServer((request, response) => {
    started();
    void serveAppRequest(request, response, {
      appPort: (server.address() as AddressInfo).port,
      clientFiles: new Map(),
      render
    }).then(settle);
  });
  opened.server = server;
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  return {url, signal: controller.signal, abort: () => controller.abort(), hasStarted, settled};
}
