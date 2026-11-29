import {mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {createServer, request} from 'node:http';
import type {AddressInfo} from 'node:net';
import {join} from 'node:path';

import {readSandboxFile, SANDBOX_DIR} from '@typerionlabs/runtime/pages';
import {afterAll, beforeAll, expect, test} from 'vitest';

import {close} from '#/server/listen.ts';
import {readSandboxRequest, startSandboxServer} from '#/server/sandboxServer.ts';

/*
 * Constants.
 */

const SANDBOX_PORT = 5281;

const TAILNET_HOSTNAME = 'mac.tail1234.ts.net';

/** A sibling of the build whose name starts with the build's own, which a prefix check would let in. */
const SIBLING_DIR = join(SANDBOX_DIR, '..', 'sandbox-x');

/*
 * Tests.
 */

beforeAll(() => {
  mkdirSync(SIBLING_DIR, {recursive: true});
  writeFileSync(join(SIBLING_DIR, 'escape.js'), 'export {};');
});

afterAll(() => {
  rmSync(SIBLING_DIR, {recursive: true, force: true});
});

test("a sandbox serves the path asked of a notebook's own name", () => {
  expect(
    readSandboxRequest(`abc.localhost:${SANDBOX_PORT}`, '/runtime.html?parent=x', SANDBOX_PORT, undefined)
  ).toEqual({network: 'loopback', pathname: '/runtime.html'});
});

test("the tailnet's one name is served only while the tailnet is", () => {
  const host = `${TAILNET_HOSTNAME}:${SANDBOX_PORT}`;
  expect(readSandboxRequest(host, '/runtime.html', SANDBOX_PORT, TAILNET_HOSTNAME)).toEqual({
    network: 'tailnet',
    pathname: '/runtime.html'
  });
  expect(readSandboxRequest(host, '/runtime.html', SANDBOX_PORT, undefined)).toBeUndefined();
});

test("a request under the app's name, another host or port, or no host is refused", () => {
  for (const host of [
    `127.0.0.1:${SANDBOX_PORT}`,
    `localhost:${SANDBOX_PORT}`,
    `evil.example:${SANDBOX_PORT}`,
    `abc.${TAILNET_HOSTNAME}:${SANDBOX_PORT}`,
    `100.64.0.1:${SANDBOX_PORT}`,
    'abc.localhost:1',
    `${TAILNET_HOSTNAME}:1`,
    undefined
  ]) {
    expect(readSandboxRequest(host, '/runtime.html', SANDBOX_PORT, TAILNET_HOSTNAME)).toBeUndefined();
  }
});

test('each network’s pages take only the app on that network as their parent', async () => {
  const sandboxPort = await findFreePort();
  const appPort = sandboxPort - 1;
  const servers = await startSandboxServer(appPort, {protocol: 'https:', hostname: TAILNET_HOSTNAME});
  try {
    const local = await readRuntimePage(`abc.localhost:${sandboxPort}`, sandboxPort);
    expect(local.policy).toContain(`frame-ancestors http://127.0.0.1:${appPort}`);
    expect(local.agentCluster).toBe('?1');
    expect(local.body).not.toContain(TAILNET_HOSTNAME);
    const tailnet = await readRuntimePage(`${TAILNET_HOSTNAME}:${sandboxPort}`, sandboxPort);
    expect(tailnet.policy).toContain(`frame-ancestors https://${TAILNET_HOSTNAME}:${appPort}`);
    expect(tailnet.agentCluster).toBe('?1');
    expect(tailnet.body).toContain(`https://${TAILNET_HOSTNAME}:${appPort}`);
    expect(tailnet.body).not.toContain(`http://127.0.0.1:${appPort}`);
  } finally {
    await Promise.all(servers.map(close));
  }
});

test('a page of the build reads at the path the build wrote it', () => {
  expect(readSandboxFile('/runtime.html')?.contentType).toBe('text/html; charset=utf-8');
});

test('no other spelling of a page reads, and no path reaches outside the build', () => {
  for (const pathname of [
    '/RUNTIME.html',
    '/runtime%2Ehtml',
    '/runtime.html/',
    '/../sandbox-x/escape.js',
    '/..%2Fsandbox-x/escape.js'
  ]) {
    expect(readSandboxFile(pathname), pathname).toBeUndefined();
  }
});

/*
 * Helpers.
 */

/**
 * A port the system has free, so the sandbox server takes it beside every other server here. The
 * sandbox's port follows the app's, so the test asks for the sandbox's and derives the app's.
 * @sideEffect Listens on the loopback for a moment.
 */
async function findFreePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>(listening => probe.listen(0, '127.0.0.1', listening));
  const {port} = probe.address() as AddressInfo;
  await new Promise(closed => probe.close(closed));
  return port;
}

/** The runtime page as the sandbox server answers it to `host`, its policy and its body. */
function readRuntimePage(
  host: string,
  port: number
): Promise<{readonly policy: string; readonly agentCluster: string; readonly body: string}> {
  return new Promise((resolve, reject) => {
    const outgoing = request({host: '127.0.0.1', port, path: '/runtime.html', headers: {host}}, response => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => {
        resolve({
          policy: String(response.headers['content-security-policy'] ?? ''),
          agentCluster: String(response.headers['origin-agent-cluster'] ?? ''),
          body: Buffer.concat(chunks).toString('utf8')
        });
      });
    });
    outgoing.on('error', reject);
    outgoing.end();
  });
}
