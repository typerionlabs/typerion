import {mkdtempSync, rmSync} from 'node:fs';
import {createServer, request} from 'node:http';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {createTestAssetCache} from '@typerionlabs/config/testAssets';
import {RUNTIME_FILES} from '@typerionlabs/runtime/runtime-files';
import type {RuntimeFile} from '@typerionlabs/runtime/runtime-files';
import {afterEach, expect, test, vi} from 'vitest';

import {close} from '#/server/listen.ts';
import {createMachineRuntimeFileStore} from '#/server/localServers.ts';
import {readLocalRuntimeFilesPort, startRuntimeFilesServer} from '#/server/runtimeFilesServer.ts';
import type {RuntimeFileStore} from '#/server/runtimeFilesServer.ts';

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
  const {store} = createMachineRuntimeFileStore(cacheDir);
  const {servers, downloads} = await startRuntimeFilesServer(APP_PORT, `http://${host}`, store, {
    tailnet: {protocol: 'https:', hostname: TAILNET_HOSTNAME}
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

test('streams a file to the ask that starts its download, and completes it only once its pin matches', async () => {
  const lock = await readPyodideLock();
  const half = Math.floor(lock.body.byteLength / 2);
  const gate = Promise.withResolvers<void>();
  const read = vi.fn<RuntimeFileStore['read']>(async function* () {
    yield lock.body.subarray(0, half);
    await gate.promise;
    yield lock.body.subarray(half);
  });
  const port = await findFreePort();
  const host = `runtime.localhost:${port}`;
  const {servers} = await startRuntimeFilesServer(APP_PORT, `http://${host}`, {fill: 'on-request', read});
  try {
    expect(read).not.toHaveBeenCalled();
    const streaming = streamPath(host, port, lock.file.servedPath, half);
    expect(await streaming.firstPart).toBe(half);
    const waiting = streamPath(host, port, lock.file.servedPath).answer;
    gate.resolve();
    expect(await streaming.answer).toEqual({status: 200, bytes: lock.body.byteLength, isComplete: true});
    expect(await waiting).toEqual({status: 200, bytes: lock.body.byteLength, isComplete: true});
    expect((await readPath(host, port, lock.file.servedPath)).status).toBe(200);
    expect(read).toHaveBeenCalledTimes(1);
  } finally {
    await Promise.all(servers.map(close));
  }
});

test('cuts a streamed file that fails its pin, keeps nothing of it, and reads it again on the next ask', async () => {
  const lock = await readPyodideLock();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const read = vi.fn<RuntimeFileStore['read']>(async function* () {
    yield Buffer.from('not the pinned bytes');
  });
  const port = await findFreePort();
  const host = `runtime.localhost:${port}`;
  const {servers} = await startRuntimeFilesServer(APP_PORT, `http://${host}`, {fill: 'on-request', read});
  try {
    expect((await streamPath(host, port, lock.file.servedPath).answer).isComplete).toBe(false);
    expect((await streamPath(host, port, lock.file.servedPath).answer).isComplete).toBe(false);
    expect(read).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("isn't the file Typerion pinned"));
  } finally {
    await Promise.all(servers.map(close));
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

/** The Pyodide lock's pin and bytes, from the machine's dependency cache. */
async function readPyodideLock(): Promise<{readonly file: RuntimeFile; readonly body: Buffer}> {
  const file = RUNTIME_FILES.find(candidate => candidate.key === 'pyodide/pyodide-lock.json');
  if (file === undefined) {
    throw new Error('The runtime pins no Pyodide lock.');
  }
  const {body} = await createTestAssetCache().read(file.url);
  return {file, body};
}

/**
 * Asks for `path`: `firstPart` settles with the bytes received once at least `partBytes` have, since
 * the network may split a chunk, and `answer` once the response ends or its connection is cut.
 */
function streamPath(
  host: string,
  port: number,
  path: string,
  partBytes = 1
): {
  readonly firstPart: Promise<number>;
  readonly answer: Promise<{
    readonly status: number | undefined;
    readonly bytes: number;
    readonly isComplete: boolean;
  }>;
} {
  const first = Promise.withResolvers<number>();
  const answer = new Promise<{
    readonly status: number | undefined;
    readonly bytes: number;
    readonly isComplete: boolean;
  }>(resolve => {
    const outgoing = request({host: '127.0.0.1', port, path, headers: {host}}, response => {
      const received = {bytes: 0};
      response.on('data', (chunk: Buffer) => {
        received.bytes += chunk.byteLength;
        if (received.bytes >= partBytes) {
          first.resolve(received.bytes);
        }
      });
      response.on('end', () =>
        resolve({status: response.statusCode, bytes: received.bytes, isComplete: true})
      );
      response.on('error', () =>
        resolve({status: response.statusCode, bytes: received.bytes, isComplete: false})
      );
    });
    outgoing.on('error', () => resolve({status: undefined, bytes: 0, isComplete: false}));
    outgoing.end();
  });
  return {firstPart: first.promise, answer};
}
