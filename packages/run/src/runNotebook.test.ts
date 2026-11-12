import {mkdtempSync, rmSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

import type {ImportResolver} from '@typerionlabs/compiler/check';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {afterAll, describe, expect, it} from 'vite-plus/test';

import {computeExitCode, runNotebook} from '#/runNotebook.ts';
import type {RunOptions} from '#/runNotebook.ts';

/*
 * Constants.
 */

/** What `globalSetup.ts` builds. */
const HOST_DIR = fileURLToPath(new URL('../dist/host/', import.meta.url));
const SANDBOX_DIR = fileURLToPath(new URL('../dist/sandbox/', import.meta.url));

const FIXTURES = new URL('../fixtures/', import.meta.url);

/** A profile of this suite's own, so a run never writes to the real home directory. */
const PROFILE_DIR = mkdtempSync(join(tmpdir(), 'typerion-run-profile-'));

/** How long a TypeScript-only run may take, well past a cold browser's start. */
const RUN_TIMEOUT_MS = 20_000;

/** The test's own deadline, past the run's, so a hung browser fails rather than holds the suite. */
const TEST_TIMEOUT_MS = 45_000;

const resolveNothing: ImportResolver = async () => ({kind: 'missing'});

/*
 * Tests.
 */

describe('runNotebook in headless Chromium', () => {
  afterAll(() => {
    rmSync(PROFILE_DIR, {recursive: true, force: true});
  });

  it(
    'runs every cell of a clean notebook, with its logs and values, and exits 0',
    async () => {
      const {report} = await run('clean');
      expect(report).toMatchObject({
        ok: true,
        cells: [
          {
            name: 'orbit',
            status: 'finished',
            logs: [{level: 'log', text: 'orbit ready'}],
            values: [{name: 'days', preview: '365.25'}]
          },
          {
            name: 'label',
            status: 'finished',
            values: [{name: 'label', preview: expect.stringContaining('365.25 days')}]
          }
        ],
        uncaught: []
      });
      expect(computeExitCode(report)).toBe(0);
    },
    TEST_TIMEOUT_MS
  );

  it(
    'keeps notebook code from reaching a service on this machine, by any spelling or a socket',
    async () => {
      const hits: string[] = [];
      const service = createServer((request, response) => {
        hits.push(request.url ?? '');
        response.end('secret');
      });
      service.on('upgrade', (request, socket) => {
        hits.push(`socket ${request.url ?? ''}`);
        socket.destroy();
      });
      await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
      const {port} = service.address() as AddressInfo;
      try {
        const {report} = await runNotebook(
          computeReachSource(port),
          await computeOptions('reach.typerion.md')
        );
        expect(report.cells).toMatchObject([
          {
            name: 'probe',
            status: 'finished',
            values: [{name: 'reached', preview: expect.stringContaining('blocked blocked blocked')}]
          }
        ]);
        expect(hits).toEqual([]);
      } finally {
        service.close();
      }
    },
    TEST_TIMEOUT_MS
  );

  it(
    "refuses a file the lock lists in this command's words, and still says an unlisted one isn't in the notebook",
    async () => {
      const {report} = await run('stars');
      const errors = Object.fromEntries(report.cells.map(cell => [cell.name, cell.error?.split('\n')[0]]));
      expect(errors).toEqual({
        count: "Error: `data/stars.csv` couldn't be read. This command doesn't read a notebook's files yet.",
        first: expect.stringContaining(
          "`data/stars.csv` couldn't be read. This command doesn't read a notebook's files yet."
        ),
        none: 'Error: This notebook has no file `data/none.csv`.'
      });
    },
    TEST_TIMEOUT_MS
  );

  it(
    'reports a cell that throws and the one it blocks, and exits 1',
    async () => {
      const {report} = await run('throws');
      expect(report).toMatchObject({
        ok: false,
        cells: [
          {name: 'broken', status: 'failed', error: expect.stringContaining('JSON')},
          {name: 'after', status: 'skipped', blockedBy: 'broken'}
        ]
      });
      expect(computeExitCode(report)).toBe(1);
    },
    TEST_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

/**
 * @sideEffect Serves the built pages and starts a browser.
 * @throws `MissingBrowserError` when no browser is installed, which fails the test by name.
 */
async function run(name: string): ReturnType<typeof runNotebook> {
  const source = await readFile(new URL(`${name}.typerion.md`, FIXTURES), 'utf8');
  return runNotebook(source, await computeOptions(`${name}.typerion.md`));
}

async function computeOptions(notebook: string): Promise<RunOptions> {
  return {
    notebook,
    tools: await loadCompileTools(),
    resolve: resolveNothing,
    hostDir: HOST_DIR,
    sandboxDir: SANDBOX_DIR,
    profileDir: PROFILE_DIR,
    timeoutMs: RUN_TIMEOUT_MS
  };
}

/** A notebook whose one cell asks a service on this machine's `port` for its answer, three ways. */
function computeReachSource(port: number): string {
  return [
    '---',
    'typerion: 1',
    "title: 'Reach'",
    '---',
    '',
    '```ts {#probe}',
    'const tryFetch = (url: string): Promise<string> =>',
    "  fetch(url).then(response => response.text(), () => 'blocked');",
    'const trySocket = (url: string): Promise<string> =>',
    '  new Promise(resolve => {',
    '    const socket = new WebSocket(url);',
    "    socket.onopen = () => resolve('open');",
    "    socket.onclose = () => resolve('blocked');",
    '  });',
    'export const reached: string = [',
    `  await tryFetch('http://127.0.0.1:${port}/'),`,
    `  await tryFetch('http://localhost.:${port}/dot'),`,
    `  await trySocket('ws://127.0.0.1:${port}/socket')`,
    "].join(' ');",
    '```'
  ].join('\n');
}
