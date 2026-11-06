import {readdirSync, readFileSync} from 'node:fs';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {createRequire} from 'node:module';
import type {AddressInfo} from 'node:net';
import {basename} from 'node:path';
import {fileURLToPath} from 'node:url';

import {buildNotebook, listBuiltInExports} from '@typerionlabs/compiler';
import type {CompileTools} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {readNotebookFile} from '@typerionlabs/format';
import {createServer} from 'vite-plus';
import type {TestProject} from 'vite-plus/test/node';

import {RUNTIME_PAGE_PATH} from '#/frames.ts';
import {fillSandboxConfig} from '#/sandboxConfig.ts';
import type {RunCell} from '#/schemas/messages.ts';
import {CHART_FONT_FACES} from '#/theme.ts';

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

const SANDBOX_ROOT = fileURLToPath(new URL('./src/sandbox/', import.meta.url));

/** A host every browser should send to this machine, which gives the sandbox an origin of its own. */
const SANDBOX_HOST = 'sandbox.localhost';

const LOOPBACK_ADDRESS = '127.0.0.1';

const OTHER_APP_ORIGIN = 'http://other-app.localhost:1';

/*
 * Config.
 */

/**
 * Serves the runtime page on a second origin, as a deployed sandbox is.
 * @sideEffect Starts a dev server for the sandbox until the returned teardown.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  project.provide('builtFixtures', await buildFixtures());
  project.provide('declaredBuiltInExports', listBuiltInExports());
  const {host, port} = project.config.api;
  const servers = await Promise.all([
    startSandbox([`http://${String(host)}:${String(port)}`], 'warn'),
    // Its refusal of the test page is what the tests expect, so its server keeps quiet about it.
    startSandbox([OTHER_APP_ORIGIN], 'silent')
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
 * A sandbox server whose pages' config allows `appOrigins`, as a host fills it at serve time.
 * @sideEffect Starts a dev server until its `close`.
 */
async function startSandbox(
  appOrigins: readonly string[],
  logLevel: 'warn' | 'silent'
): Promise<{readonly origin: string; readonly close: () => Promise<void>}> {
  const server = await createServer({
    configFile: false,
    root: SANDBOX_ROOT,
    logLevel,
    server: {host: LOOPBACK_ADDRESS, port: 0, hmr: false},
    plugins: [
      {
        name: 'fill-sandbox-config',
        // Only the runtime page is configured with app origins.
        transformIndexHtml: (html, context) =>
          context.path.startsWith(RUNTIME_PAGE_PATH)
            ? fillSandboxConfig(html, {appOrigins: [...appOrigins]})
            : html
      },
      {
        name: 'serve-chart-font',
        configureServer: viteServer => {
          viteServer.middlewares.use(serveChartFont);
        }
      }
    ]
  });
  await server.listen();
  const {port} = server.httpServer!.address() as AddressInfo;
  return {origin: `http://${SANDBOX_HOST}:${port}`, close: () => server.close()};
}

/**
 * A sandbox serves the design system's copy of the fonts rather than keeping its own.
 * @sideEffect Answers a request for a chart font face with the design system's file.
 */
function serveChartFont(request: IncomingMessage, response: ServerResponse, next: () => void): void {
  const face = CHART_FONT_FACES.find(candidate => candidate.path === request.url);
  if (face === undefined) {
    next();
    return;
  }
  response.setHeader('Content-Type', 'font/woff2');
  response.end(
    readFileSync(createRequire(import.meta.url).resolve(`@typerionlabs/ui/fonts/${basename(face.path)}`))
  );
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
