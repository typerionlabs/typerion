import {afterAll, describe, expect, test, vi} from 'vite-plus/test';

import {
  disposers,
  readCellResult,
  readExport,
  readFixture,
  SANDBOX_ORIGIN,
  startRuntime
} from '#/runtimeHost.fixture.ts';
import type {CellResult, Runtime} from '#/runtimeHost.fixture.ts';
import RUN_CELL from '#/sandbox/r/runCell.R?raw';
import {loadWebR} from '#/sandbox/r/webR.ts';
import type {RunCell, RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Constants.
 */

/** webR's build of CRAN for the R webR runs. */
const REPO_URL = 'https://repo.r-wasm.org/bin/emscripten/contrib/4.6/';

const WEBR_URL = 'https://webr.r-wasm.org/v0.6.0/';

const WEBR_CORE_FILES = ['webr.mjs', 'webr-worker.js', 'R.js', 'R.wasm', 'libRblas.so', 'libRlapack.so'];

/** Long enough to download webR from its CDN and start R. */
const WEBR_TEST_TIMEOUT_MS = 120_000;

/*
 * Tests.
 */

afterAll(() => {
  vi.unstubAllGlobals();
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

/** One runtime for the suite, whose R starts once, as a notebook's does, so the tests hold one R. */
const shared: {runtime: Runtime | undefined} = {runtime: undefined};

// Each test downloads webR from its CDN, or reads it from the browser's cache, so these need the network.
describe('R cells, with webR live from its CDN', () => {
  test(
    'start R from checked core files, which read a file R needs later only once it is checked',
    async () => {
      const networkFetch = globalThis.fetch;
      const fetched: string[] = [];
      vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
        fetched.push(input);
        return networkFetch(input, init);
      });

      const webR = await loadWebR(() => undefined, new AbortController().signal);
      const shelter = await new webR.Shelter();
      const {result} = await shelter.captureR(
        'format(as.POSIXct("2026-11-06 12:00", tz = "UTC"), tz = "America/Los_Angeles", usetz = TRUE)',
        {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
      );
      const formatted = await result.toJs();
      await webR.evalRVoid(RUN_CELL);
      const {result: dropped} = await shelter.captureR(
        `{
        .typerion$register("cell.gone", list(value = 1))
        .typerion$register("cell.kept", list(value = 2))
        assign("cell.gone", list(language = "r"), envir = .typerion$imported)
        .typerion$drop("cell.gone")
        .typerion$drop("cell.unknown")
        c(isNamespaceLoaded("cell.gone"),
          exists("cell.gone", envir = .typerion$imported, inherits = FALSE),
          cell.kept::value == 2)
      }`,
        {env: await new shelter.REnvironment({}), withAutoprint: false, captureGraphics: false}
      );
      const namespaces = await dropped.toJs();
      await shelter.purge();
      webR.close();
      vi.unstubAllGlobals();

      expect(formatted).toMatchObject({values: ['2026-11-06 04:00:00 PST']});
      expect(namespaces).toMatchObject({values: [false, false, true]});
      expect(fetched).toEqual(WEBR_CORE_FILES.map(file => `${WEBR_URL}${file}`));
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'read a TypeScript signal, share their own names, and run again with the cells below when it changes',
    async () => {
      const {runtime, from, results, since} = await runShared(readFixture('r'));

      expect(results.map(result => [result.name, result.type])).toEqual([
        ['source', 'cell-finished'],
        ['scaled-up', 'cell-finished'],
        ['reader', 'cell-finished'],
        ['bump', 'cell-finished']
      ]);
      const [, scaledUp, reader] = results;
      expect(readExports(scaledUp)).toEqual([
        ['doubled', '4'],
        ['label', '"4 m"'],
        ['missing', 'true']
      ]);
      expect(readExport(reader, 'reader', 'message')).toBe('"4 m from 4"');
      const rerun = await waitSince(
        runtime,
        from,
        message => readExport(message, 'reader', 'message') === '"10 m from 10"'
      );
      expect(rerun.type).toBe('cell-finished');
      expect(since().flatMap(message => (message.type === 'cell-log' ? message.entries : []))).toEqual([
        {level: 'log', text: 'scaled 4'},
        {level: 'log', text: 'scaled 10'}
      ]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    "fail in R's own words, and say why a name they read isn't there",
    async () => {
      const {results, since} = await runShared(readFixture('r-errors'));
      const byName = new Map(results.map(result => [result.name, result]));

      expect(readError(byName.get('boom'))).toBe("Error in divide(0): can't divide by zero");
      expect(readError(byName.get('top-level'))).toBe('Error: at the top');
      expect(byName.get('reads-boom')).toMatchObject({type: 'cell-skipped', blockedBy: 'boom'});
      expect(readError(byName.get('wants-function'))).toBe(
        [
          "Error: 'describe' is not an exported object from 'namespace:cell.source'",
          "cell.source's describe is a function, which only TypeScript cells can import."
        ].join('\n')
      );
      expect(readError(byName.get('wants-unshared'))).toBe(
        [
          "Error: 'hidden' is not an exported object from 'namespace:cell.source'",
          'cell.source shares value. Export a name from that cell to share it.'
        ].join('\n')
      );
      expect(readError(byName.get('marks-missing'))).toBe(
        'Error: nowhere is marked @export, but the cell never defines it.'
      );
      expect(readError(byName.get('greedy'))).toMatch(
        /^R ran out of memory: a browser gives it 2 GB at most\. Work on less data at once\.\n\nError in numeric\(6e\+08\): cannot allocate vector of length 600000000$/
      );
      expect(readError(byName.get('typo'))).toMatch(/^Error: line 2:0: unexpected end of input/);
      expect(readExports(byName.get('chatty'))).toEqual([['quiet', '"still runs"']]);
      expect(
        since().flatMap(message =>
          message.type === 'cell-log' && message.name === 'chatty' ? message.entries : []
        )
      ).toEqual([
        {level: 'info', text: 'hello'},
        {level: 'warn', text: 'Warning: careful'}
      ]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'nested empty and populated table columns survive an R to TypeScript to R round trip',
    async () => {
      const {results} = await runShared(readFixture('r-nested-tables'));
      expect(readExports(results.find(result => result.name === 'seen'))).toEqual([['answer', '42']]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'keep what values mean across languages, and keep R code in R',
    async () => {
      const {results} = await runShared(readFixture('r-values'));
      const byName = new Map(results.map(result => [result.name, result]));

      expect(readExports(byName.get('seen'))).toEqual([
        ['kinds', '["POSIXct", "2026-11-06T12:00:00Z", "numeric", "data.frame"]'],
        ['checks', '[true, true, true, true, true]'],
        ['texts', '["say \\"hi\\"\\n`there`", "if|...|a b|back`tick"]'],
        ['framed', '["row.names", "mixed", "", "2", "list"]'],
        ['deepest', '1'],
        ['frame', '[{day: 2026-11-06T00:00:00.000Z, level: "high", n: 2}]'],
        ['named', '{a: 1, b: 2}'],
        ['nested', '[1, "two", {three: 3}]'],
        ['nothing', 'null'],
        ['missing', '[1, null]'],
        ['triple', 'R function'],
        ['model', 'R lm']
      ]);
      expect(readExports(byName.get('uses-code'))).toEqual([
        ['tripled', '9'],
        ['slope', '-5.34']
      ]);
      expect(readExports(byName.get('back'))).toEqual([
        ['dayText', '"2026-11-06T00:00:00.000Z"'],
        ['isNull', 'true'],
        ['level', '"high"'],
        ['missingText', '"[1,null]"'],
        ['nestedText', '"[1,\\"two\\",{\\"three\\":3}]"'],
        ['sum', '3']
      ]);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'stop when asked, after which R starts afresh and the cells it lost run again',
    async () => {
      const runtime = readSharedRuntime();
      const from = runtime.messages.length;
      const since = (): readonly RuntimeMessage[] => runtime.messages.slice(from);
      const runId = runtime.host.run(readFixture('r-stop'));
      await runtime.waitFor(message => message.type === 'cell-started' && message.name === 'spin');
      runtime.host.stopCell('spin');

      const spin = await waitSince(runtime, from, message => readCellResult(message)?.name === 'spin');
      const reader = await waitSince(
        runtime,
        from,
        message => readExport(message, 'reader', 'shown') === '21'
      );

      expect(readError(readCellResult(spin))).toBe(
        'This cell was stopped before it finished. R starts afresh for the next run.'
      );
      expect(reader.type).toBe('cell-finished');
      expect(readNames(since(), 'before')).toEqual(['cell-finished', 'cell-finished']);
      expect(readNames(since(), 'spin')).toEqual(['cell-failed']);
      expect(since().some(message => message.type === 'run-finished' && message.runId === runId)).toBe(true);
    },
    WEBR_TEST_TIMEOUT_MS
  );

  // Downloads Pyodide from its CDN as well.
  test(
    "read Python cells' values, share their own with Python, and say which names stay code",
    async () => {
      const {results} = await runShared(readFixture('r-python'));
      const byName = new Map(results.map(result => [result.name, result]));

      expect(readExports(byName.get('r-reads'))).toEqual([
        ['plus', '8'],
        ['twice', 'R function']
      ]);
      expect(readExports(byName.get('py-reads'))).toEqual([['result', '80']]);
      expect(readError(byName.get('py-wants-code'))).toContain(
        "cell.r_reads's twice is an R function, which only R cells can import."
      );
      expect(readError(byName.get('r-wants-code'))).toContain(
        "cell.py_source's halve is a Python function, which only Python cells can import."
      );
    },
    WEBR_TEST_TIMEOUT_MS
  );

  // Downloads glue from webR's build of CRAN as well.
  test(
    "install a package on first use, report its archive's hash for the lock, and run only the pinned bytes",
    async () => {
      const {results, since} = await runShared(readFixture('r-packages'));
      const byName = new Map(results.map(result => [result.name, result]));
      const reported = since().flatMap(message =>
        message.type === 'cell-packages' ? [[message.name, message.packages] as const] : []
      );

      expect(readExports(byName.get('greets'))).toEqual([['greeting', '"Hello from R"']]);
      expect(readError(byName.get('unknown'))).toBe(
        "Error: notapackageanywhere isn't in webR's build of CRAN, so it can't run in the browser."
      );
      const refusal =
        'Error: Packages install here when a cell first uses one, as library(glue), at the version the notebook pins and checked against its hash.';
      expect(readError(byName.get('installs'))).toBe(refusal);
      expect(readError(byName.get('mounts'))).toBe(refusal);
      expect(readExports(byName.get('repos'))).toEqual([
        ['repos', `"${SANDBOX_ORIGIN}/typerion-webr/repo/"`]
      ]);
      expect(reported.map(([cellName, packages]) => [cellName, Object.keys(packages)])).toEqual([
        ['greets', ['glue']]
      ]);
      const glue = reported[0]?.[1].glue;
      if (glue === undefined) {
        throw new Error("The run didn't report glue.");
      }
      const archive = await fetch(`${REPO_URL}glue_${glue.version}.tgz`).then(response =>
        response.arrayBuffer()
      );
      expect(glue.sha256).toBe(await computeSha256Hex(archive));

      const greets = readFixture('r-packages').filter(cell => cell.name === 'greets');
      const pinned = await runShared(
        greets.map(cell =>
          'language' in cell && cell.language === 'r'
            ? {...cell, packages: {glue: {version: glue.version, sha256: '0'.repeat(64)}}}
            : cell
        )
      );
      expect(readError(pinned.results[0])).toBe(
        `Error: glue ${glue.version} changed since it was pinned: webR's build of CRAN no longer serves the file whose hash the notebook holds.`
      );
    },
    WEBR_TEST_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

/** @sideEffect Starts the suite's runtime on first use, which the suite's teardown removes. */
function readSharedRuntime(): Runtime {
  shared.runtime ??= startRuntime();
  return shared.runtime;
}

/**
 * Runs `cells` in the suite's runtime, which replace the cells of the run before.
 * @sideEffect Runs the cells, and waits for the run to finish.
 * @returns The run's results, and every message since it began.
 */
async function runShared(cells: readonly RunCell[]): Promise<{
  readonly runtime: Runtime;
  readonly from: number;
  readonly results: readonly CellResult[];
  readonly since: () => readonly RuntimeMessage[];
}> {
  const runtime = readSharedRuntime();
  const from = runtime.messages.length;
  const since = (): readonly RuntimeMessage[] => runtime.messages.slice(from);
  const runId = runtime.host.run(cells);
  await waitSince(runtime, from, message => message.type === 'run-finished' && message.runId === runId);
  return {runtime, from, results: since().flatMap(message => readCellResult(message) ?? []), since};
}

/** The first message since `from` that `isWanted`, as it arrives. */
function waitSince(
  runtime: Runtime,
  from: number,
  isWanted: (message: RuntimeMessage) => boolean
): Promise<RuntimeMessage> {
  const seen = new Set(runtime.messages.slice(0, from));
  return runtime.waitFor(message => !seen.has(message) && isWanted(message));
}

function readExports(result: CellResult | undefined): readonly (readonly [string, string])[] {
  if (result?.type !== 'cell-finished') {
    throw new Error(`The cell didn't finish: ${JSON.stringify(result)}`);
  }
  return result.exports.map(entry => [entry.name, entry.preview]);
}

async function computeSha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

function readNames(messages: readonly RuntimeMessage[], cellName: string): readonly string[] {
  return messages.flatMap(message => {
    const result = readCellResult(message);
    return result?.name === cellName ? [result.type] : [];
  });
}

function readError(result: CellResult | undefined): string {
  if (result?.type !== 'cell-failed') {
    throw new Error(`The cell didn't fail: ${JSON.stringify(result)}`);
  }
  return result.error;
}
