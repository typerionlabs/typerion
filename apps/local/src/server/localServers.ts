import type {Server} from 'node:http';

import type {Plugin, ViteDevServer} from 'vite-plus';

import {close} from '#/server/listen.ts';
import {answerOffAppRequest, startIpv6Redirect} from '#/server/loopback.ts';
import type * as SandboxServerModule from '#/server/sandboxServer.ts';

/*
 * Constants.
 */

/**
 * Loaded through Vite rather than with the config, since the runtime's own imports need a bundler's
 * resolution.
 */
const SANDBOX_SERVER_MODULE = '/src/server/sandboxServer.ts';

/*
 * Helpers.
 */

/**
 * The dev server as the app serves itself: under `127.0.0.1` alone, with `localhost` and `[::1]` sent
 * there, and the sandboxes on the next port. Each starts before the app listens, so a taken port fails
 * the start before Vite prints its URL. A restart closes them before the next start takes the ports.
 * @sideEffect The returned plugin starts and stops servers with Vite's.
 */
export function localServers(): Plugin {
  let running: readonly Server[] = [];
  return {
    name: 'typerion-local-servers',
    apply: 'serve',
    configureServer(server) {
      const appPort = server.config.server.port;
      const listenApp = server.listen.bind(server);
      server.listen = async (...args) => {
        running = await startBesideApp(server, appPort);
        return listenApp(...args);
      };
      server.middlewares.use((request, response, next) => {
        if (answerOffAppRequest(request, response, appPort) === 'serve') {
          next();
        }
      });
    },
    // Each of the server's environments closes the plugin, so the first close stops the servers.
    async closeBundle() {
      const stopping = running;
      running = [];
      await Promise.all(stopping.map(close));
    }
  };
}

/** @sideEffect Starts the sandbox servers, and the `[::1]` redirect where IPv6 is on. */
async function startBesideApp(server: ViteDevServer, appPort: number): Promise<readonly Server[]> {
  const {startSandboxServer} = (await server.ssrLoadModule(
    SANDBOX_SERVER_MODULE
  )) as typeof SandboxServerModule;
  const sandboxes = await startSandboxServer(appPort);
  const redirect = await startIpv6Redirect(appPort);
  return redirect === undefined ? sandboxes : [...sandboxes, redirect];
}
