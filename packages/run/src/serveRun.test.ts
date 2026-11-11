import {request} from 'node:http';
import {fileURLToPath} from 'node:url';

import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test';

import {serveRun} from '#/serveRun.ts';

/*
 * Types.
 */

type Answer = {readonly status: number; readonly csp: string | undefined; readonly body: string};

/*
 * Constants.
 */

/** What `globalSetup.ts` builds. */
const HOST_DIR = fileURLToPath(new URL('../dist/host/', import.meta.url));
const SANDBOX_DIR = fileURLToPath(new URL('../dist/sandbox/', import.meta.url));

/*
 * Tests.
 */

describe('serveRun', () => {
  const servers: {current?: Awaited<ReturnType<typeof serveRun>>} = {};
  beforeAll(async () => {
    servers.current = await serveRun(HOST_DIR, SANDBOX_DIR);
  });
  afterAll(async () => {
    await servers.current?.close();
  });

  it('serves the host on localhost and the sandbox on 127.0.0.1, both at loopback ports', () => {
    expect(servers.current?.hostOrigin).toMatch(/^http:\/\/localhost:\d+$/);
    expect(servers.current?.sandboxOrigin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it('fills the runtime page with the host as the one app that may frame it', async () => {
    const {hostOrigin, sandboxOrigin} = readServers(servers.current);
    const answer = await get(sandboxOrigin, '/runtime.html');
    expect(answer.status).toBe(200);
    expect(answer.body).toContain(`&quot;appOrigins&quot;:[&quot;${hostOrigin}&quot;]`);
    expect(answer.csp).toContain(`frame-ancestors ${hostOrigin}`);
  });

  it('serves the host page with a policy that frames only the sandbox', async () => {
    const {hostOrigin, sandboxOrigin} = readServers(servers.current);
    const answer = await get(hostOrigin, '/host.html');
    expect(answer.status).toBe(200);
    expect(answer.csp).toContain(`frame-src ${sandboxOrigin}`);
  });

  it('answers nothing on the host past its own page, though the CLI sits beside it', async () => {
    const {hostOrigin} = readServers(servers.current);
    expect((await get(hostOrigin, '/cli.js')).status).toBe(404);
  });

  it('refuses a request that names another host on either server, as a rebinding page would', async () => {
    const {hostOrigin, sandboxOrigin} = readServers(servers.current);
    expect((await get(hostOrigin, '/host.html', 'attacker.example')).status).toBe(421);
    expect((await get(sandboxOrigin, '/runtime.html', 'attacker.example')).status).toBe(421);
  });

  it('answers a request target that is no URL with 400, and keeps serving', async () => {
    const {sandboxOrigin} = readServers(servers.current);
    expect((await get(sandboxOrigin, 'http://[')).status).toBe(400);
    expect((await get(sandboxOrigin, '/runtime.html')).status).toBe(200);
  });
});

/*
 * Helpers.
 */

function readServers(
  current: Awaited<ReturnType<typeof serveRun>> | undefined
): Awaited<ReturnType<typeof serveRun>> {
  if (current === undefined) {
    throw new Error('The run servers didn’t start.');
  }
  return current;
}

/**
 * A GET to the server's own loopback port, with `host` as the `Host` header, the origin's by default.
 * `localhost` is reached at `127.0.0.1`, the one address the servers listen on.
 */
async function get(origin: string, path: string, host?: string): Promise<Answer> {
  const url = new URL(origin);
  return new Promise((resolve, reject) => {
    const sent = request(
      {host: '127.0.0.1', port: url.port, path, headers: {host: host ?? url.host}},
      response => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          const csp = response.headers['content-security-policy']?.toString();
          resolve({status: response.statusCode ?? 0, csp, body: Buffer.concat(chunks).toString('utf8')});
        });
      }
    );
    sent.on('error', reject);
    sent.end();
  });
}
