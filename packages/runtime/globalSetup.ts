import {readdirSync, readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import type {IncomingMessage, Server, ServerResponse} from 'node:http';
import type {AddressInfo} from 'node:net';
import {fileURLToPath} from 'node:url';

import {buildNotebook, listBuiltInExports} from '@typerionlabs/compiler';
import type {CompileTools} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {installTestAssetFetch} from '@typerionlabs/config/testAssets';
import {readNotebookFile} from '@typerionlabs/format';
import type {Cell} from '@typerionlabs/format';
import {build} from 'vite-plus';
import type {TestProject} from 'vite-plus/test/node';

import {CONFIGURED_PAGE_PATHS, computeSandboxPolicy, fillSandboxConfig, readSandboxFile} from '#/pages.ts';
import type {SandboxConfig} from '#/pages.ts';
import {pythonDiagnosticsBuild} from '#/pythonDiagnosticsBuild.fixture.ts';
import type {RunCell} from '#/schemas/messages.ts';

import {
  buildAsyncGraphFixture,
  buildCapturedGraphFixture,
  buildControlGraphFixture,
  buildReactGraphFixture,
  buildReplacementFixtures,
  buildSqlGraphFixture
} from './capturedGraph.fixture.ts';
import type {CapturedGraphFixture} from './capturedGraph.fixture.ts';

/*
 * Types.
 */

type BuiltFixture = readonly RunCell[];

type CompiledFixtureCell = Extract<RunCell, {readonly javascript: string}>;

type FixtureBuild = {
  readonly cells: BuiltFixture;
  readonly packages: Readonly<Record<string, string>>;
};

/** The request log `vite.config.ts` keeps for the browser suites. */
declare module 'vitest/browser' {
  export interface BrowserCommands {
    watchRequests: () => Promise<void>;
    readRequests: () => Promise<readonly string[]>;
  }
}

declare module 'vite-plus/test' {
  export interface ProvidedContext {
    readonly builtFixtures: Readonly<Record<string, BuiltFixture>>;
    readonly capturedGraphFixture: CapturedGraphFixture;
    readonly replacementGraphFixtures: readonly [CapturedGraphFixture, CapturedGraphFixture];
    readonly sqlGraphFixture: CapturedGraphFixture;
    readonly reactGraphFixture: CapturedGraphFixture;
    readonly asyncGraphFixture: CapturedGraphFixture;
    readonly controlGraphFixture: CapturedGraphFixture;
    /** The module URL of each npm import of each fixture, as its build pinned them on esm.sh. */
    readonly fixturePackages: Readonly<Record<string, Readonly<Record<string, string>>>>;
    /** Another host and port than the test page's, whose server allows the test page. */
    readonly sandboxOrigin: string;
    /** A sandbox whose server allows only another app, so it refuses the test page. */
    readonly refusingSandboxOrigin: string;
    /** What the compiler declares each built-in module exports, which the runtime must give. */
    readonly declaredBuiltInExports: Readonly<Record<string, readonly string[]>>;
    /**
     * A host apart from the sandbox, which counts every request it gets: `/hits` lists their paths, so a
     * test can tell whether a figure reached it.
     */
    readonly beaconOrigin: string;
  }
}

/*
 * Constants.
 */

const FIXTURES = new URL('./fixtures/', import.meta.url);

const FILE_SUFFIX = '.typerion.md';

const VITE_CONFIG = fileURLToPath(new URL('./vite.config.ts', import.meta.url));

/** A host every browser should send to this machine, which gives the sandbox an origin of its own. */
const SANDBOX_HOST = 'sandbox.localhost';

const LOOPBACK_ADDRESS = '127.0.0.1';

const OTHER_APP_ORIGIN = 'http://other-app.localhost:1';

const BEACON_HITS_PATH = '/hits';

/** A small public table, as a cell reads one from a URL. */
const BEACON_CSV_PATH = '/stars.csv';

const BEACON_CSV = 'name,peak\nsun,500\n';

/** The same table as JSON, as a cell reads an API's answer. */
const BEACON_JSON_PATH = '/stars.json';

const BEACON_JSON = '[{"name":"sun","peak":500}]';

/** The same table from a host that doesn't let other pages read it, as most sites don't. */
const BEACON_PRIVATE_CSV_PATH = '/private-stars.csv';

/** A table the host says it doesn't have, which answers, unlike a host that refuses. */
const BEACON_MISSING_CSV_PATH = '/missing-stars.csv';

const NOT_FOUND_STATUS = 404;

/** A host that takes a request and never answers it. */
const BEACON_SILENT_PATH = '/silent-stars.csv';

/** A host that answers at once and sends its table slowly. */
const BEACON_SLOW_CSV_PATH = '/slow-stars.csv';

/** Longer than any short bound a test sets on a response starting, so a slow body outlasts it. */
const SLOW_BODY_DELAY_MS = 1000;

/** How the beacon answers each path of its own, apart from `/hits`. */
const BEACON_ANSWERS: ReadonlyMap<string, (response: ServerResponse) => void> = new Map([
  [BEACON_CSV_PATH, sendCsv],
  [BEACON_PRIVATE_CSV_PATH, sendCsv],
  [BEACON_MISSING_CSV_PATH, sendNotFound],
  [BEACON_SILENT_PATH, () => undefined],
  [BEACON_SLOW_CSV_PATH, sendCsvSlowly],
  [BEACON_JSON_PATH, sendJson]
]);

/*
 * Config.
 */

/**
 * Builds the sandbox pages as a release does, and serves the build on a second origin as a host does.
 * @sideEffect Writes `SANDBOX_DIR`, and starts two sandbox servers until the returned teardown.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const restoreFetch = installTestAssetFetch();
  try {
    await build({
      configFile: VITE_CONFIG,
      plugins: [pythonDiagnosticsBuild()],
      worker: {plugins: () => [pythonDiagnosticsBuild()]}
    });
    const tools = await loadCompileTools();
    const fixtures = await buildFixtures(tools);
    project.provide('capturedGraphFixture', await buildCapturedGraphFixture(tools));
    project.provide('replacementGraphFixtures', await buildReplacementFixtures(tools));
    project.provide('sqlGraphFixture', await buildSqlGraphFixture(tools));
    project.provide('reactGraphFixture', await buildReactGraphFixture(tools));
    project.provide('asyncGraphFixture', await buildAsyncGraphFixture(tools));
    project.provide('controlGraphFixture', await buildControlGraphFixture(tools));
    project.provide(
      'builtFixtures',
      Object.fromEntries(Object.entries(fixtures).map(([name, fixture]) => [name, fixture.cells]))
    );
    project.provide(
      'fixturePackages',
      Object.fromEntries(Object.entries(fixtures).map(([name, fixture]) => [name, fixture.packages]))
    );
    project.provide('declaredBuiltInExports', listBuiltInExports());
    const {host, port} = project.config.api;
    const testPageOrigin = `http://${String(host)}:${String(port)}`;
    const servers = await Promise.all([
      startSandbox({appOrigins: [testPageOrigin]}, {appOrigins: [testPageOrigin]}),
      // Its policy lets the test page frame it, so only the page's own check of its tag can refuse it.
      startSandbox({appOrigins: [OTHER_APP_ORIGIN]}, {appOrigins: [testPageOrigin]}),
      startBeacon()
    ]);
    const [allowing, refusing, beacon] = servers;
    project.provide('sandboxOrigin', allowing.origin);
    project.provide('refusingSandboxOrigin', refusing.origin);
    project.provide('beaconOrigin', beacon.origin);
    return async () => {
      await Promise.all(servers.map(server => server.close())).finally(restoreFetch);
    };
  } catch (error) {
    restoreFetch();
    throw error;
  }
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
    close: () => closeServer(server)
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
  // Each page's own policy, as a host sends it. The cells' pages allow no inline script, so a page of
  // ours that slips one in fails every test that loads it.
  response.setHeader('Content-Security-Policy', computeSandboxPolicy(pathname, configs.policyConfig));
  const isConfigured = CONFIGURED_PAGE_PATHS.includes(pathname);
  response.end(
    isConfigured ? fillSandboxConfig(file.content.toString('utf8'), configs.tagConfig) : file.content
  );
}

/**
 * A server that answers every request empty, but for a small CSV at `/stars.csv` and as JSON at
 * `/stars.json`, and lists the paths it got at `/hits`, to any page. `/private-stars.csv` serves the
 * CSV to no page but its own, and
 * `/missing-stars.csv` answers not found. `/silent-stars.csv` never answers, and `/slow-stars.csv`
 * sends its headers at once and the CSV after `SLOW_BODY_DELAY_MS`.
 * @sideEffect Starts a server on loopback until its `close`.
 */
async function startBeacon(): Promise<{readonly origin: string; readonly close: () => Promise<void>}> {
  const hits: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? '';
    if (path !== BEACON_PRIVATE_CSV_PATH) {
      response.setHeader('Access-Control-Allow-Origin', '*');
    }
    answerBeacon(path, response, hits);
  });
  await new Promise<void>(listening => server.listen(0, LOOPBACK_ADDRESS, listening));
  const {port} = server.address() as AddressInfo;
  return {
    origin: `http://${LOOPBACK_ADDRESS}:${port}`,
    close: () => closeServer(server)
  };
}

/** @sideEffect Answers `response`, and adds `path` to `hits` when it's none of the beacon's own. */
function answerBeacon(path: string, response: ServerResponse, hits: string[]): void {
  if (path === BEACON_HITS_PATH) {
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(hits));
    return;
  }
  const answer = BEACON_ANSWERS.get(path);
  if (answer !== undefined) {
    answer(response);
    return;
  }
  hits.push(path);
  response.end();
}

/** @sideEffect Answers `response` with the CSV. */
function sendCsv(response: ServerResponse): void {
  response.setHeader('Content-Type', 'text/csv');
  response.end(BEACON_CSV);
}

/** @sideEffect Answers `response` with the JSON table. */
function sendJson(response: ServerResponse): void {
  response.setHeader('Content-Type', 'application/json');
  response.end(BEACON_JSON);
}

/** @sideEffect Answers `response` not found. */
function sendNotFound(response: ServerResponse): void {
  response.statusCode = NOT_FOUND_STATUS;
  response.end();
}

/** @sideEffect Starts `response` now and finishes its CSV after `SLOW_BODY_DELAY_MS`. */
function sendCsvSlowly(response: ServerResponse): void {
  const firstLineEnd = BEACON_CSV.indexOf('\n') + 1;
  response.setHeader('Content-Type', 'text/csv');
  // Firefox exposes a streaming response after its first body chunk, not after empty headers.
  response.write(BEACON_CSV.slice(0, firstLineEnd));
  setTimeout(() => response.end(BEACON_CSV.slice(firstLineEnd)), SLOW_BODY_DELAY_MS);
}

/**
 * A browser keeps its connections open, so they're closed first, or the server would wait on them.
 * @sideEffect Closes the server and every connection to it.
 */
function closeServer(server: Server): Promise<void> {
  server.closeAllConnections();
  return new Promise(closed => server.close(() => closed()));
}

async function buildFixtures(tools: CompileTools): Promise<Readonly<Record<string, FixtureBuild>>> {
  const names = readdirSync(FIXTURES)
    .filter(name => name.endsWith(FILE_SUFFIX))
    .map(name => name.slice(0, -FILE_SUFFIX.length));
  const built: (readonly [string, FixtureBuild])[] = [];
  // One at a time, since the builds share the compiler's one session.
  for (const name of names) {
    built.push(await buildFixture(tools, name));
  }
  return Object.fromEntries(built);
}

/**
 * A fixture that imports a package resolves it on esm.sh, as the editor's check does.
 * @sideEffect Reads and compiles the fixture source.
 */
async function buildFixture(tools: CompileTools, name: string): Promise<readonly [string, FixtureBuild]> {
  const read = readNotebookFile(readFileSync(new URL(`${name}${FILE_SUFFIX}`, FIXTURES), 'utf8'));
  if (read.notebook === undefined) {
    throw new Error(`The fixture ${name} doesn't read: ${read.problems[0].code}.`);
  }
  const result = await buildNotebook(tools, read.notebook, () => Promise.resolve({kind: 'missing'}));
  if (result.packageFailures.length > 0) {
    const reasons = result.packageFailures.map(failure => `${failure.name}: ${failure.reason}`).join('; ');
    throw new Error(
      `The fixture ${name} imports npm packages, so building it needs esm.sh, which didn't serve them (${reasons}).`
    );
  }
  if (result.built === undefined) {
    throw new Error(`The fixture ${name} doesn't build: ${JSON.stringify(result.problems)}`);
  }
  const builtByCell = computeCompiledFixtureCells(read.notebook.cells, result.built.javascriptByCell);
  // Native-language cells have no emitted JavaScript, so preserve the notebook's full order.
  const cells = read.notebook.cells.flatMap(cell => computeFixtureRunCells(cell, builtByCell));
  return [name, {cells, packages: Object.fromEntries(result.built.moduleUrlByPackage)}];
}

function computeCompiledFixtureCells(
  cells: readonly Cell[],
  javascriptByCell: ReadonlyMap<string, string>
): ReadonlyMap<string, CompiledFixtureCell> {
  const metadataByCell = new Map(cells.map(cell => [cell.name, cell] as const));
  const builtByCell = new Map<string, CompiledFixtureCell>();
  for (const [cellName, javascript] of javascriptByCell) {
    builtByCell.set(cellName, computeCompiledFixtureCell(cellName, javascript, metadataByCell.get(cellName)));
  }
  return builtByCell;
}

function computeCompiledFixtureCell(
  cellName: string,
  javascript: string,
  cell: Cell | undefined
): CompiledFixtureCell {
  const viewShell = cell?.shell;
  if (cell?.language === 'sql') {
    return {name: cellName, javascript, viewShell, language: 'sql'};
  }
  return {name: cellName, javascript, viewShell};
}

function computeFixtureRunCells(
  cell: Cell,
  builtByCell: ReadonlyMap<string, CompiledFixtureCell>
): readonly RunCell[] {
  const native = computeNativeFixtureRunCell(cell);
  if (native !== undefined) {
    return [native];
  }
  const built = builtByCell.get(cell.name);
  return built === undefined ? [] : [built];
}

function computeNativeFixtureRunCell(cell: Cell): RunCell | undefined {
  if (cell.language === 'py') {
    return {name: cell.name, language: 'python', source: cell.source};
  }
  if (cell.language === 'r' || cell.language === 'lua') {
    return {name: cell.name, language: cell.language, source: cell.source};
  }
  return undefined;
}
