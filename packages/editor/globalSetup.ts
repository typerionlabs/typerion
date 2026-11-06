import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {createServer} from 'node:http';
import type {IncomingMessage, ServerResponse} from 'node:http';

import {
  computeSandboxPolicy,
  CONFIGURED_PAGE_PATHS,
  fillSandboxConfig,
  readSandboxFile,
  SANDBOX_DIR
} from '@typerionlabs/runtime/pages';

import {SANDBOX_PORT, TEST_PAGE_PORT} from '#/sandbox.fixture.ts';

/*
 * Constants.
 */

const CONFIG = {appOrigins: [`http://127.0.0.1:${TEST_PAGE_PORT}`]};

/*
 * Config.
 */

/**
 * Serves the runtime's built sandbox pages on every `*.localhost` host, as a host app does, so a browser
 * suite can run cells for real. The pages are built first when they aren't yet.
 * @sideEffect Builds the runtime's pages when missing, and serves them until the returned teardown.
 */
export default async function setup(): Promise<() => Promise<void>> {
  if (!existsSync(SANDBOX_DIR)) {
    const built = spawnSync('bun', ['run', '--filter', '@typerionlabs/runtime', 'build'], {stdio: 'inherit'});
    if (built.status !== 0) {
      throw new Error('The runtime’s sandbox pages didn’t build, so no browser suite can run a cell.');
    }
  }
  const server = createServer(serveSandboxPage);
  await new Promise<void>(resolve => server.listen(SANDBOX_PORT, '127.0.0.1', resolve));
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
function serveSandboxPage(request: IncomingMessage, response: ServerResponse): void {
  const path = new URL(request.url ?? '/', 'http://sandbox').pathname;
  const file = readSandboxFile(path);
  if (file === undefined) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    'Content-Type': file.contentType,
    'Content-Security-Policy': computeSandboxPolicy(path, CONFIG)
  });
  const isConfigured = CONFIGURED_PAGE_PATHS.includes(path);
  response.end(isConfigured ? fillSandboxConfig(file.content.toString('utf8'), CONFIG) : file.content);
}
