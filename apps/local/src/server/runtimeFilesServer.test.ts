import {mkdtempSync, rmSync} from 'node:fs';
import {createServer, request} from 'node:http';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterEach, expect, test, vi} from 'vitest';

import {close} from '#/server/listen.ts';
import {readLocalRuntimeFilesPort, startRuntimeFilesServer} from '#/server/runtimeFilesServer.ts';

/*
 * Constants.
 */

const TAILNET_HOSTNAME = 'mac.tail1234.ts.net';

const APP_PORT = 5380;

/*
 * Tests.
 */

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('serves the runtime files origin only when it names a port under this machine’s localhost', () => {
  expect(readLocalRuntimeFilesPort('http://runtime.localhost:5392')).toBe(5392);
  expect(readLocalRuntimeFilesPort(undefined)).toBeUndefined();
  expect(readLocalRuntimeFilesPort('')).toBeUndefined();
  expect(readLocalRuntimeFilesPort('https://runtime.example')).toBeUndefined();
  expect(readLocalRuntimeFilesPort('http://runtime.localhost')).toBeUndefined();
  expect(readLocalRuntimeFilesPort('http://localhost.example:5392')).toBeUndefined();
});

test('starts with no network, serving its page to the app on either network, and no file it lacks', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Promise.reject(new TypeError('fetch failed')))
  );
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const port = await findFreePort();
  const host = `runtime.localhost:${port}`;
  const cacheDir = mkdtempSync(join(tmpdir(), 'runtime-files-cache-'));
  const {servers, downloads} = await startRuntimeFilesServer(APP_PORT, `http://${host}`, {
    tailnet: {protocol: 'https:', hostname: TAILNET_HOSTNAME},
    cacheDir
  });
  try {
    await downloads;
    const page = await readPath(host, port, '/runtime-files.html');
    expect(page.status).toBe(200);
    expect(page.agentCluster).toBe('?1');
    expect(page.policy).toContain(
      `frame-ancestors http://127.0.0.1:${APP_PORT} https://${TAILNET_HOSTNAME}:${APP_PORT}`
    );
    expect((await readPath(host, port, '/webr/0.6.0/R.wasm')).status).toBe(404);
    expect((await readPath(`127.0.0.1:${port}`, port, '/runtime-files.html')).status).toBe(421);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("can't serve webr/R.wasm"));
  } finally {
    await Promise.all(servers.map(close));
    rmSync(cacheDir, {recursive: true, force: true});
  }
});

/*
 * Helpers.
 */

/** @sideEffect Listens on the loopback for a moment. */
async function findFreePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>(listening => probe.listen(0, '127.0.0.1', listening));
  const {port} = probe.address() as AddressInfo;
  await new Promise(closed => probe.close(closed));
  return port;
}

/** What the server answers `host` for `path`: its status and policy. */
function readPath(
  host: string,
  port: number,
  path: string
): Promise<{readonly status: number | undefined; readonly policy: string; readonly agentCluster: string}> {
  return new Promise((resolve, reject) => {
    const outgoing = request({host: '127.0.0.1', port, path, headers: {host}}, response => {
      response.resume();
      response.on('end', () => {
        resolve({
          status: response.statusCode,
          policy: String(response.headers['content-security-policy'] ?? ''),
          agentCluster: String(response.headers['origin-agent-cluster'] ?? '')
        });
      });
    });
    outgoing.on('error', reject);
    outgoing.end();
  });
}
