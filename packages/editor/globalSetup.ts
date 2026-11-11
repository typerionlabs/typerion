import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {fileURLToPath} from 'node:url';

import {
  computeSandboxPolicy,
  CONFIGURED_PAGE_PATHS,
  fillSandboxConfig,
  readSandboxFile,
  SANDBOX_DIR
} from '@typerionlabs/runtime/pages';
import type {SandboxConfig} from '@typerionlabs/runtime/pages';
import type {TestProject} from 'vite-plus/test/node';

import {checkSandboxNeedsBuild} from '#/sandboxFreshness.ts';

/*
 * Constants.
 */

const SANDBOX_PORT_OFFSET = 1;

/*
 * Config.
 */

/**
 * Serves the runtime's built sandbox pages on every `*.localhost` host, as a host app does, so a browser
 * suite can run cells for real. Stale or missing pages are built first.
 * @sideEffect Builds stale runtime pages, and serves them until the returned teardown.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  if (checkSandboxNeedsBuild(fileURLToPath(new URL('../../', import.meta.url)), SANDBOX_DIR)) {
    const built = spawnSync('bun', ['run', '--filter', '@typerionlabs/runtime', 'build'], {stdio: 'inherit'});
    if (built.status !== 0) {
      throw new Error('The runtime’s sandbox pages didn’t build, so no browser suite can run a cell.');
    }
  }
  const {host, port} = project.config.api;
  if (port === undefined) {
    throw new Error('The editor browser test API has no configured port.');
  }
  const sandboxPort = port + SANDBOX_PORT_OFFSET;
  const config: SandboxConfig = {appOrigins: [`http://${String(host)}:${port}`]};
  const server = createServer((request, response) => serveSandboxPage(request, response, config));
  await new Promise<void>(resolve => server.listen(sandboxPort, '127.0.0.1', resolve));
  project.provide('editorSandboxPort', sandboxPort);
  return () =>
    new Promise(resolve => {
      server.close(() => resolve());
      // A browser keeps its connections open, which would hold the close, and the run, forever.
      server.closeAllConnections();
    });
}

/*
 * Helpers.
 */

/** @sideEffect Answers the request. */
function serveSandboxPage(request: IncomingMessage, response: ServerResponse, config: SandboxConfig): void {
  const path = new URL(request.url ?? '/', 'http://sandbox').pathname;
  const file = readSandboxFile(path);
  if (file === undefined) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    'Content-Type': file.contentType,
    'Content-Security-Policy': computeSandboxPolicy(path, config)
  });
  const isConfigured = CONFIGURED_PAGE_PATHS.includes(path);
  response.end(isConfigured ? fillSandboxConfig(file.content.toString('utf8'), config) : file.content);
}
