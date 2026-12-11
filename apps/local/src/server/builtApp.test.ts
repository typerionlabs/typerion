import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {createServer, request} from 'node:http';
import type {Server} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {RUNTIME_FILES_DIR, SANDBOX_DIR} from '@typerionlabs/runtime/pages';
import {afterEach, expect, test, vi} from 'vitest';

import {close, startBuiltApp} from '#/server/builtApp.ts';
import type {BuiltAppDirs} from '#/server/builtApp.ts';
import {listen} from '#/server/listen.ts';
import type {RuntimeFileStore} from '#/server/runtimeFilesServer.ts';

/*
 * Types.
 */

type Answer = {
  readonly status: number | undefined;
  readonly headers: Record<string, unknown>;
  readonly body: string;
};

/*
 * Constants.
 */

/** A server entry that answers with what it was asked, as the app's render would answer a page. */
const SERVER_ENTRY = `export default {
  async fetch(request) {
    const body = request.method === 'POST' ? await request.text() : '';
    return new Response(\`rendered \${request.method} \${new URL(request.url).pathname} \${body}\`, {
      status: 200,
      headers: {'Content-Type': 'text/html; charset=utf-8'}
    });
  }
};
`;

const UNREAD_STORE: RuntimeFileStore = {
  fill: 'on-request',
  read: () => {
    throw new Error('Not read in this test.');
  }
};

const folders = new Set<string>();

const started = new Set<Server>();

/*
 * Tests.
 */

afterEach(async () => {
  await Promise.all([...started].map(close));
  started.clear();
  for (const folder of folders) {
    rmSync(folder, {recursive: true, force: true});
  }
  folders.clear();
  vi.unstubAllEnvs();
});

test('serves client files, renders every other path, and keeps its sandboxes and runtime files beside it', async () => {
  for (const variable of [
    'TYPERION_SANDBOX_DIR',
    'TYPERION_NOTEBOOK_FOLDER',
    'TYPERION_NOTEBOOK_HISTORY',
    'TYPERION_APP_ORIGIN'
  ]) {
    vi.stubEnv(variable, undefined);
  }
  const appPort = await findFreePorts();
  const {url, servers} = await startBuiltApp(appPort, createBuild(), UNREAD_STORE, {
    root: '/notebooks',
    historyRoot: '/cache/history'
  });
  for (const server of servers) {
    started.add(server);
  }

  expect(url).toBe(`http://127.0.0.1:${appPort}/`);
  expect(process.env.TYPERION_SANDBOX_DIR).toBe(SANDBOX_DIR);
  // The app's server keeps the folder, its versions apart from it, and answers only its own origin.
  expect(process.env.TYPERION_NOTEBOOK_FOLDER).toBe('/notebooks');
  expect(process.env.TYPERION_NOTEBOOK_HISTORY).toBe('/cache/history');
  expect(process.env.TYPERION_APP_ORIGIN).toBe(`http://127.0.0.1:${appPort}`);
  const hashed = await ask(appPort, `127.0.0.1:${appPort}`, '/assets/entry-abc123.js');
  expect(hashed).toMatchObject({status: 200, body: 'export {};'});
  expect(hashed.headers).toMatchObject({
    'content-type': 'text/javascript; charset=utf-8',
    'cache-control': 'public, max-age=31536000, immutable'
  });
  const icon = await ask(appPort, `127.0.0.1:${appPort}`, '/favicon.svg');
  expect(icon.headers['cache-control']).toBe('no-cache');
  expect(await ask(appPort, `127.0.0.1:${appPort}`, '/drafts/abc/edit')).toMatchObject({
    status: 200,
    body: 'rendered GET /drafts/abc/edit '
  });
  expect(await ask(appPort, `127.0.0.1:${appPort}`, '/_serverFn/x', 'arguments')).toMatchObject({
    body: 'rendered POST /_serverFn/x arguments'
  });
  expect(await ask(appPort, `localhost:${appPort}`, '/about')).toMatchObject({
    status: 302,
    headers: {location: `http://127.0.0.1:${appPort}/about`}
  });
  expect((await ask(appPort + 1, `abc.localhost:${appPort + 1}`, '/runtime.html')).status).toBe(200);
  expect((await ask(appPort + 2, `runtime.localhost:${appPort + 2}`, '/runtime-files.html')).status).toBe(
    200
  );
});

test('a taken port fails the start naming --port, and releases the ports it had taken', async () => {
  const appPort = await findFreePorts();
  const holder = createServer();
  await listen(holder, appPort + 2, '127.0.0.1', 'a holder');
  started.add(holder);

  await expect(startBuiltApp(appPort, createBuild(), UNREAD_STORE)).rejects.toThrow(
    `Port ${appPort + 2} is taken, so Typerion can't serve its runtime files. Pass --port to use another.`
  );
  const sandboxPort = createServer();
  await listen(sandboxPort, appPort + 1, '127.0.0.1', 'the freed sandbox port');
  started.add(sandboxPort);
});

/*
 * Helpers.
 */

/** @sideEffect Writes a client build and a server entry into a temporary folder. */
function createBuild(): BuiltAppDirs {
  const root = mkdtempSync(join(tmpdir(), 'typerion-built-app-'));
  folders.add(root);
  const client = join(root, 'client');
  mkdirSync(join(client, 'assets'), {recursive: true});
  writeFileSync(join(client, 'assets', 'entry-abc123.js'), 'export {};');
  writeFileSync(join(client, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const serverEntry = join(root, 'server.mjs');
  writeFileSync(serverEntry, SERVER_ENTRY);
  return {client, serverEntry, sandbox: SANDBOX_DIR, runtimeFiles: RUNTIME_FILES_DIR};
}

/** What `127.0.0.1:port` answers `host` for `path`, posting `body` when one is given. */
function ask(port: number, host: string, path: string, body?: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const method = body === undefined ? 'GET' : 'POST';
    const outgoing = request({host: '127.0.0.1', port, path, method, headers: {host}}, response => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => {
        resolve({
          status: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(chunks).toString()
        });
      });
    });
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}

/** An app port whose next two ports are free too, each checked by listening on it. */
async function findFreePorts(): Promise<number> {
  const probe = createServer();
  await listen(probe, 0, '127.0.0.1', 'a probe');
  const address = probe.address();
  await close(probe);
  const appPort = typeof address === 'object' && address !== null ? address.port : 0;
  const companions = [createServer(), createServer()];
  try {
    await Promise.all(
      companions.map((server, index) => listen(server, appPort + index + 1, '127.0.0.1', 'a probe'))
    );
  } catch {
    return findFreePorts();
  } finally {
    await Promise.all(companions.filter(server => server.listening).map(close));
  }
  return appPort;
}
