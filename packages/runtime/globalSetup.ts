import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import type {IncomingMessage, ServerResponse} from 'node:http';
import type {AddressInfo} from 'node:net';
import {extname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

import {buildNotebook, listBuiltInExports} from '@typerionlabs/compiler';
import type {CompileTools} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {readNotebookFile} from '@typerionlabs/format';
import {build} from 'vite-plus';
import type {TestProject} from 'vite-plus/test/node';

import {CONFIGURED_PAGE_PATHS, computeFrameAncestors, fillSandboxConfig, SANDBOX_DIR} from '#/pages.ts';
import type {SandboxConfig} from '#/pages.ts';
import type {RunCell} from '#/schemas/messages.ts';

/*
 * Types.
 */

type BuiltFixture = readonly RunCell[];

declare module 'vite-plus/test' {
  export interface ProvidedContext {
    readonly builtFixtures: Readonly<Record<string, BuiltFixture>>;
    /** Another host and port than the test page's, whose server allows the test page. */
    readonly sandboxOrigin: string;
    /** A sandbox whose server allows only another app, so it refuses the test page. */
    readonly refusingSandboxOrigin: string;
    /** What the compiler declares each built-in module exports, which the runtime must give. */
    readonly declaredBuiltInExports: Readonly<Record<string, readonly string[]>>;
  }
}

/*
 * Constants.
 */

const FIXTURES = new URL('./fixtures/', import.meta.url);

const FILE_SUFFIX = '.typerion.md';

const VITE_CONFIG = fileURLToPath(new URL('./vite.config.ts', import.meta.url));

/** Anything else under the build is not served. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

/** A host every browser should send to this machine, which gives the sandbox an origin of its own. */
const SANDBOX_HOST = 'sandbox.localhost';

const LOOPBACK_ADDRESS = '127.0.0.1';

/**
 * Scripts from the sandbox origin, a cell's own blob modules and code it builds at run time, but no
 * inline script, so a page of ours that slips one in fails every test that loads it.
 */
const TEST_SCRIPT_POLICY = "script-src 'self' blob: 'unsafe-eval'";

const OTHER_APP_ORIGIN = 'http://other-app.localhost:1';

/*
 * Config.
 */

/**
 * Builds the sandbox pages as a release does, and serves the build on a second origin as a host does.
 * @sideEffect Writes `SANDBOX_DIR`, and starts two sandbox servers until the returned teardown.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  await build({configFile: VITE_CONFIG});
  project.provide('builtFixtures', await buildFixtures());
  project.provide('declaredBuiltInExports', listBuiltInExports());
  const {host, port} = project.config.api;
  const testPageOrigin = `http://${String(host)}:${String(port)}`;
  const servers = await Promise.all([
    startSandbox({appOrigins: [testPageOrigin]}, {appOrigins: [testPageOrigin]}),
    // Its policy lets the test page frame it, so only the page's own check of its tag can refuse it.
    startSandbox({appOrigins: [OTHER_APP_ORIGIN]}, {appOrigins: [testPageOrigin]})
  ]);
  const [allowing, refusing] = servers;
  project.provide('sandboxOrigin', allowing.origin);
  project.provide('refusingSandboxOrigin', refusing.origin);
  return async () => {
    await Promise.all(servers.map(server => server.close()));
  };
}

/*
 * Helpers.
 */

/**
 * A sandbox server as a host serves the built pages, filling their tag from `tagConfig` and sending
 * the policy for `policyConfig`, which a host keeps the same.
 * @sideEffect Starts a server on loopback until its `close`.
 */
async function startSandbox(
  tagConfig: SandboxConfig,
  policyConfig: SandboxConfig
): Promise<{readonly origin: string; readonly close: () => Promise<void>}> {
  const server = createServer((request, response) =>
    serveSandboxFile(request, response, {tagConfig, policyConfig})
  );
  await new Promise<void>(listening => server.listen(0, LOOPBACK_ADDRESS, listening));
  const {port} = server.address() as AddressInfo;
  return {
    origin: `http://${SANDBOX_HOST}:${port}`,
    close: () => new Promise(closed => server.close(() => closed()))
  };
}

/**
 * A file of the build, with each configured page's tag filled, and sent with the policy that keeps
 * other sites from framing it, which only a page heeds.
 * @sideEffect Answers the request.
 */
function serveSandboxFile(
  request: IncomingMessage,
  response: ServerResponse,
  configs: {readonly tagConfig: SandboxConfig; readonly policyConfig: SandboxConfig}
): void {
  const {pathname} = new URL(request.url ?? '/', 'http://sandbox.localhost');
  const file = readSandboxFile(pathname);
  if (file === undefined) {
    response.writeHead(404).end();
    return;
  }
  response.setHeader('Content-Type', file.contentType);
  response.setHeader(
    'Content-Security-Policy',
    `${computeFrameAncestors(configs.policyConfig)}; ${TEST_SCRIPT_POLICY}`
  );
  const isConfigured = CONFIGURED_PAGE_PATHS.includes(pathname);
  response.end(
    isConfigured ? fillSandboxConfig(file.content.toString('utf8'), configs.tagConfig) : file.content
  );
}

/** A file of the build by its served path, or `undefined` for none, or one outside the build. */
function readSandboxFile(
  pathname: string
): {readonly content: Buffer; readonly contentType: string} | undefined {
  const filePath = resolveSandboxPath(pathname);
  if (filePath === undefined || !existsSync(filePath)) {
    return undefined;
  }
  const contentType = CONTENT_TYPES[extname(filePath)];
  return contentType === undefined ? undefined : {content: readFileSync(filePath), contentType};
}

/** A path with a malformed escape, or one that climbs out of the build, names no file of it. */
function resolveSandboxPath(pathname: string): string | undefined {
  try {
    const filePath = resolve(SANDBOX_DIR, `.${decodeURIComponent(pathname)}`);
    return filePath.startsWith(SANDBOX_DIR) ? filePath : undefined;
  } catch {
    return undefined;
  }
}

async function buildFixtures(): Promise<Readonly<Record<string, BuiltFixture>>> {
  const tools = await loadCompileTools();
  const names = readdirSync(FIXTURES)
    .filter(name => name.endsWith(FILE_SUFFIX))
    .map(name => name.slice(0, -FILE_SUFFIX.length));
  const built: (readonly [string, BuiltFixture])[] = [];
  // One at a time, since the builds share the compiler's one session.
  for (const name of names) {
    built.push(await buildFixture(tools, name));
  }
  return Object.fromEntries(built);
}

async function buildFixture(tools: CompileTools, name: string): Promise<readonly [string, BuiltFixture]> {
  const read = readNotebookFile(readFileSync(new URL(`${name}${FILE_SUFFIX}`, FIXTURES), 'utf8'));
  if (read.notebook === undefined) {
    throw new Error(`The fixture ${name} doesn't read: ${read.problems[0].code}.`);
  }
  const result = await buildNotebook(tools, read.notebook, () => Promise.resolve({kind: 'missing'}));
  if (result.built === undefined) {
    throw new Error(`The fixture ${name} doesn't build: ${JSON.stringify(result.problems)}`);
  }
  const shellByCell = new Map(read.notebook.cells.map(cell => [cell.name, cell.shell]));
  const cells = [...result.built.javascriptByCell].map(([cellName, javascript]): RunCell => {
    const viewShell = shellByCell.get(cellName);
    return viewShell === undefined ? {name: cellName, javascript} : {name: cellName, javascript, viewShell};
  });
  return [name, cells];
}
