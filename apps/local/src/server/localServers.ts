import type {Server} from 'node:http';

import type {Tailnet} from '@typerionlabs/config/tailnet';
import {createTestAssetCache} from '@typerionlabs/config/testAssets';
import {createRunnableDevEnvironment, resolveConfig} from 'vite-plus';
import type {Plugin, ViteDevServer} from 'vite-plus';

import {close} from '#/server/listen.ts';
import {answerOffAppRequest, startIpv6Redirect} from '#/server/loopback.ts';
import type * as RuntimeFilesServerModule from '#/server/runtimeFilesServer.ts';
import type {RuntimeFileStore} from '#/server/runtimeFilesServer.ts';
import type * as SandboxServerModule from '#/server/sandboxServer.ts';

/*
 * Constants.
 */

/** The runtime's workspace imports need Vite's resolution in both serving modes. */
const SANDBOX_SERVER_MODULE = '/src/server/sandboxServer.ts';
const RUNTIME_FILES_SERVER_MODULE = '/src/server/runtimeFilesServer.ts';
const SANDBOX_ENVIRONMENT = 'sandbox';
const WORKSPACE_IMPORT_PATTERN = /^@typerionlabs\//;

/*
 * Helpers.
 */

/**
 * The local app's dev and built-preview servers: under `127.0.0.1`, and `tailnet`'s name when one is
 * configured, with `localhost` and `[::1]` sent to `127.0.0.1`, and sandboxes on the next port. When
 * `VITE_RUNTIME_FILES_ORIGIN` names an origin under `localhost`, the dev server serves it too. Each
 * companion starts before the app listens, so a taken port fails startup before Vite prints its URL.
 * Closing either Vite lifecycle releases the listeners before another start takes their ports.
 * @sideEffect The returned plugin starts and stops servers with Vite's.
 */
export function localServers(tailnet: Tailnet | undefined): Plugin {
  let running: readonly Server[] = [];

  /** @sideEffect Takes ownership once before awaiting companion shutdown. */
  async function stopRunning(): Promise<void> {
    const stopping = running;
    running = [];
    await Promise.all(stopping.map(close));
  }

  return {
    name: 'typerion-local-servers',
    apply: 'serve',
    configureServer(server) {
      const appPort = server.config.server.port;
      const listenApp = server.listen.bind(server);
      server.listen = async (...args) => {
        const {startSandboxServer} = (await server.ssrLoadModule(
          SANDBOX_SERVER_MODULE
        )) as typeof SandboxServerModule;
        const runtimeFiles = (await server.ssrLoadModule(
          RUNTIME_FILES_SERVER_MODULE
        )) as typeof RuntimeFilesServerModule;
        const sandboxes = await startBesideApp(appPort, tailnet, startSandboxServer);
        const origin = server.config.env.VITE_RUNTIME_FILES_ORIGIN;
        running = [...sandboxes, ...(await startRuntimeFiles(appPort, origin, tailnet, runtimeFiles))];
        return listenApp(...args);
      };
      installAppHostRouting(server, appPort, tailnet?.hostname);
    },
    async configurePreviewServer(server) {
      const appPort = server.config.preview.port;
      const {startSandboxServer} = await loadSandboxServer(server.config.root);
      running = await startBesideApp(appPort, tailnet, startSandboxServer);
      installAppHostRouting(server, appPort, tailnet?.hostname);
    },
    closeBundle: stopRunning,
    closePreviewServer: stopRunning
  };
}

/** @sideEffect Starts the sandbox servers, and the `[::1]` redirect where IPv6 is on. */
async function startBesideApp(
  appPort: number,
  tailnet: Tailnet | undefined,
  startSandboxServer: typeof SandboxServerModule.startSandboxServer
): Promise<readonly Server[]> {
  const sandboxes = await startSandboxServer(appPort, tailnet);
  const redirect = await startIpv6Redirect(appPort);
  return redirect === undefined ? sandboxes : [...sandboxes, redirect];
}

/** @sideEffect Serves the runtime files origin when `origin` names one under `localhost`. */
async function startRuntimeFiles(
  appPort: number,
  origin: string | undefined,
  tailnet: Tailnet | undefined,
  module: typeof RuntimeFilesServerModule
): Promise<readonly Server[]> {
  if (origin === undefined || module.readLocalRuntimeFilesPort(origin) === undefined) {
    return [];
  }
  const {store, report} = createMachineRuntimeFileStore();
  const {servers, downloads} = await module.startRuntimeFilesServer(appPort, origin, store, {tailnet});
  void downloads.then(report);
  return servers;
}

/**
 * Every pinned runtime file read as the server starts, from the machine's dependency cache that the
 * test runners share, so worktrees never keep separate copies. `report` says what needed the network.
 * @sideEffect The store reads and fills the machine cache.
 */
export function createMachineRuntimeFileStore(cacheDir?: string): {
  readonly store: RuntimeFileStore;
  readonly report: () => void;
} {
  const cache = createTestAssetCache({root: cacheDir});
  const read: RuntimeFileStore['read'] = async function* (file) {
    const {body, status} = await cache.read(file.url);
    if (status !== 200) {
      throw new Error(`${file.url} didn't download: it answered ${status}.`);
    }
    yield body;
  };
  return {store: {fill: 'at-start', read}, report: () => cache.report()};
}

/** @sideEffect Keeps both Vite lifecycles behind the same app-origin boundary. */
function installAppHostRouting(
  server: Pick<ViteDevServer, 'middlewares'>,
  appPort: number,
  tailnetHostname: string | undefined
): void {
  server.middlewares.use((request, response, next) => {
    if (answerOffAppRequest(request, response, appPort, tailnetHostname) === 'serve') {
      next();
    }
  });
}

/**
 * Preview has no dev module graph, and Node rejects the workspaces' `#/` imports. A short-lived Vite
 * graph resolves only the sandbox server, without starting another dev server.
 * @sideEffect Creates and closes an isolated module graph.
 */
async function loadSandboxServer(root: string): Promise<typeof SandboxServerModule> {
  const config = await resolveConfig(
    {
      root,
      configFile: false,
      envDir: false,
      environments: {
        [SANDBOX_ENVIRONMENT]: {
          consumer: 'server',
          resolve: {noExternal: [WORKSPACE_IMPORT_PATTERN]},
          dev: {moduleRunnerTransform: true}
        }
      }
    },
    'serve'
  );
  const environment = createRunnableDevEnvironment(SANDBOX_ENVIRONMENT, config, {hot: false});
  try {
    await environment.init();
    return await environment.runner.import<typeof SandboxServerModule>(SANDBOX_SERVER_MODULE);
  } finally {
    await environment.close();
  }
}
