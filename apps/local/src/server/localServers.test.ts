import {once} from 'node:events';
import {createServer} from 'node:http';

import type * as ViteModule from 'vite-plus';
import {describe, expect, it, vi} from 'vite-plus/test';

import {close} from '#/server/listen.ts';
import {localServers} from '#/server/localServers.ts';
import type * as LoopbackModule from '#/server/loopback.ts';

/*
 * Constants.
 */

const EPHEMERAL_PORT = 0;
const PREVIEW_PORT = 7390;
const servers = vi.hoisted(() => ({startSandboxServer: vi.fn(), startIpv6Redirect: vi.fn()}));

vi.mock('vite-plus', async importOriginal => ({
  ...(await importOriginal<typeof ViteModule>()),
  resolveConfig: vi.fn(async () => ({})),
  createRunnableDevEnvironment: vi.fn(() => ({
    init: vi.fn(),
    close: vi.fn(),
    runner: {import: vi.fn(async () => ({startSandboxServer: servers.startSandboxServer}))}
  }))
}));
vi.mock('#/server/loopback.ts', async importOriginal => ({
  ...(await importOriginal<typeof LoopbackModule>()),
  startIpv6Redirect: servers.startIpv6Redirect
}));

/*
 * Tests.
 */

describe('built-preview companion ownership', () => {
  it('releases its real listener when preview closes', async () => {
    const sandbox = createServer();
    sandbox.listen(EPHEMERAL_PORT, '127.0.0.1');
    await once(sandbox, 'listening');
    servers.startSandboxServer.mockResolvedValue([sandbox]);
    servers.startIpv6Redirect.mockResolvedValue(undefined);
    const plugin = localServers(undefined);
    try {
      await callHook(plugin.configurePreviewServer, {
        config: {root: process.cwd(), preview: {port: PREVIEW_PORT}},
        middlewares: {use: vi.fn()}
      });
      await callHook(plugin.closePreviewServer);
      expect(sandbox.listening).toBe(false);
    } finally {
      await callHook(plugin.closeBundle);
      await close(sandbox);
    }
  });
});

/*
 * Helpers.
 */

/** @sideEffect Invokes a lifecycle hook with Vite's unused context. */
async function callHook(hook: unknown, ...args: readonly unknown[]): Promise<void> {
  if (typeof hook !== 'function') {
    throw new Error('The Vite lifecycle hook is missing.');
  }
  await Reflect.apply(hook, {}, args);
}
