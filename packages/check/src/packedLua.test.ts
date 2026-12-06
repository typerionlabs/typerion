import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test';

import cases from '../fixtures/lua-checks.json';

/*
 * Constants.
 */

const PACKAGE = fileURLToPath(new URL('../', import.meta.url));
const INSTALL = mkdtempSync(join(tmpdir(), 'typerion-packed-lua-'));
const CLI = join(INSTALL, 'node_modules/@typerionlabs/check/dist/cli.js');
const CACHE = join(INSTALL, 'cache');
const OFFLINE = join(INSTALL, 'offline.mjs');
const RUNTIMES = [process.execPath, 'bun'];
const LOCKED = fileURLToPath(new URL('../fixtures/lua-locked.typerion.md', import.meta.url));

/*
 * Tests.
 */

beforeAll(async () => {
  const packed = await run(
    'npm',
    ['pack', '--ignore-scripts', '--json', '--pack-destination', INSTALL],
    PACKAGE
  );
  expect(packed.code).toBe(0);
  const [{filename}] = JSON.parse(packed.stdout) as {filename: string}[];
  writeFileSync(join(INSTALL, 'package.json'), '{"private":true}');
  const installed = await run(
    'npm',
    ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', join(INSTALL, filename!)],
    INSTALL
  );
  expect(installed.code).toBe(0);
  writeFileSync(OFFLINE, 'globalThis.fetch = async () => { throw new TypeError("offline"); };\n');
});

afterAll(() => rmSync(INSTALL, {recursive: true, force: true}));

describe.each(RUNTIMES)('packed Lua under %s', executable => {
  it.each(cases)('matches editor diagnostics for $name', async ({name, source, problems}) => {
    const file = join(INSTALL, `${name}.typerion.md`);
    writeFileSync(file, source);
    const checked = await run(executable, [CLI, file, '--json', '--cache-dir', CACHE], INSTALL);
    expect(checked.stderr).toBe('');
    expect(checked.code).toBe(problems.some(problem => problem.severity === 'error') ? 1 : 0);
    expect(JSON.parse(checked.stdout)).toEqual(problems);
  });

  it('names the LuaRocks download that failed offline, in JSON and text', async () => {
    const source = cases.find(item => item.name === 'package-declared')!.source;
    const file = join(INSTALL, 'offline.typerion.md');
    writeFileSync(file, source);
    const empty = mkdtempSync(join(INSTALL, 'empty-cache-'));
    for (const format of ['json', 'text']) {
      const args = ['--import', OFFLINE, CLI, file, '--cache-dir', empty];
      const checked = await run(executable, format === 'json' ? [...args, '--json'] : args, INSTALL);
      expect(checked.code).toBe(1);
      expect(checked.stderr).toBe('');
      const message =
        'Could not download LuaRocks manifest-5.4: ' +
        'https://cdn.jsdelivr.net/gh/rocks-moonscript-org/moonrocks-mirror@master/: offline; ' +
        'https://raw.githubusercontent.com/rocks-moonscript-org/moonrocks-mirror/master/: offline';
      if (format === 'json') {
        expect(JSON.parse(checked.stdout)).toContainEqual({
          cell: null,
          line: null,
          column: null,
          severity: 'error',
          message,
          language: null
        });
      } else {
        expect(checked.stdout).toContain(`error ${message}`);
      }
    }
  });

  it('downloads locked packages once, then checks them with no requests, even offline', async () => {
    const cache = mkdtempSync(join(INSTALL, 'locked-cache-'));
    const cold = await runCounted(executable, LOCKED, cache);
    expect(cold.checked).toEqual({code: 0, stdout: '[]\n', stderr: ''});
    expect(cold.requests.length).toBeGreaterThan(0);
    const warm = await runCounted(executable, LOCKED, cache);
    expect(warm).toEqual({checked: cold.checked, requests: []});
    const offline = await run(
      executable,
      ['--import', OFFLINE, CLI, LOCKED, '--json', '--cache-dir', cache],
      INSTALL
    );
    expect(offline).toEqual(cold.checked);
  });

  it('replaces a tampered cached package instead of trusting it', async () => {
    const cache = mkdtempSync(join(INSTALL, 'tampered-cache-'));
    const first = await run(executable, [CLI, LOCKED, '--json', '--cache-dir', cache], INSTALL);
    expect(first.code).toBe(0);
    const pinned = join(cache, 'pinned');
    const entries = readdirSync(pinned);
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      writeFileSync(join(pinned, entry), 'tampered');
    }
    const checked = await run(executable, [CLI, LOCKED, '--json', '--cache-dir', cache], INSTALL);
    expect(checked).toEqual(first);
    for (const entry of entries) {
      const digest = createHash('sha256')
        .update(readFileSync(join(pinned, entry)))
        .digest('hex');
      expect(`${digest}.cache`).toBe(entry);
    }
  });

  it('runs two checks at once against one empty cache', async () => {
    const cache = join(INSTALL, `parallel-cache-${executable === 'bun' ? 'bun' : 'node'}`);
    const args = [CLI, LOCKED, '--json', '--cache-dir', cache];
    const [left, right] = await Promise.all([run(executable, args, INSTALL), run(executable, args, INSTALL)]);
    expect(left).toEqual({code: 0, stdout: '[]\n', stderr: ''});
    expect(right).toEqual(left);
  });

  it('keeps scalar and aggregate calls out of table-function probes', async () => {
    const file = join(INSTALL, 'functions.typerion.md');
    writeFileSync(
      file,
      '---\ntyperion: 1\n---\n```sql {#query}\nselect round(sum(i)), sum(i) from range(3) as t(i)\n```\n'
    );
    const checked = await run(executable, [CLI, file, '--json', '--cache-dir', CACHE], INSTALL);
    expect(checked).toEqual({code: 0, stdout: '[]\n', stderr: ''});
  });

  it('rejects a changed DuckDB engine before native loading, with a machine-readable reason', async () => {
    const file = join(INSTALL, 'sql-engine.typerion.md');
    const engine = join(INSTALL, 'node_modules/@typerionlabs/check/dist/vendor/sql/duckdb-eh.wasm');
    const original = readFileSync(engine);
    const changed = Buffer.from(original);
    changed[changed.length - 1] = changed[changed.length - 1]! ^ 1;
    writeFileSync(file, '---\ntyperion: 1\n---\n```sql {#query}\nselect sum(i) from range(3) as t(i)\n```\n');
    try {
      writeFileSync(engine, changed);
      const checked = await run(executable, [CLI, file, '--json', '--cache-dir', CACHE], INSTALL);
      const message = "DuckDB's engine doesn't match its pinned SHA-256.";
      expect(checked.code).toBe(2);
      expect(JSON.parse(checked.stdout)).toEqual([
        {cell: null, line: null, column: null, severity: 'error', message, language: null}
      ]);
      expect(checked.stderr).toContain(message);
    } finally {
      writeFileSync(engine, original);
    }
  });

  it('includes a corrupt webR pin in machine-readable output', async () => {
    const cache = join(INSTALL, 'corrupt-r-cache');
    const files = ['webr.mjs', 'webr-worker.js', 'R.js', 'R.wasm', 'libRblas.so', 'libRlapack.so'];
    mkdirSync(join(cache, 'webr-0.6.0'), {recursive: true});
    for (const name of files) {
      writeFileSync(join(cache, 'webr-0.6.0', name), 'changed');
    }
    const file = join(INSTALL, 'r-engine.typerion.md');
    writeFileSync(file, '---\ntyperion: 1\n---\n```r {#main}\nvalue <- 1\n```\n');
    const checked = await run(executable, [CLI, file, '--json', '--cache-dir', cache], INSTALL);
    expect(checked.code).toBe(2);
    const [problem] = JSON.parse(checked.stdout);
    expect(problem).toMatchObject({cell: null, severity: 'error', language: null});
    expect(problem.message).toMatch(/^webR's webr\.mjs doesn't match the hash check pins/);
    expect(checked.stderr).toContain(problem.message);
  });

  it('retains package failure wording in human output', async () => {
    const fixture = cases.find(item => item.name === 'package-unimported-bad')!;
    const file = join(INSTALL, 'unimported.typerion.md');
    writeFileSync(file, fixture.source);
    const checked = await run(executable, [CLI, file, '--cache-dir', CACHE], INSTALL);
    expect(checked.code).toBe(1);
    expect(checked.stdout).toContain(`error ${fixture.problems[0]!.message}`);
  });
});

it('installs with no runtime package dependencies', () => {
  const manifest = JSON.parse(
    readFileSync(join(INSTALL, 'node_modules/@typerionlabs/check/package.json'), 'utf8')
  );
  expect(manifest.dependencies).toBeUndefined();
  expect(manifest.optionalDependencies).toBeUndefined();
  expect(manifest.peerDependencies).toBeUndefined();
});

/*
 * Helpers.
 */

/** @sideEffect Checks `file` with a `fetch` that records each request it sees. */
async function runCounted(
  executable: string,
  file: string,
  cache: string
): Promise<{checked: Awaited<ReturnType<typeof run>>; requests: readonly string[]}> {
  const log = mkdtempSync(join(INSTALL, 'requests-'));
  const preload = join(log, 'count.mjs');
  const requests = join(log, 'requests.txt');
  writeFileSync(
    preload,
    `import {appendFileSync} from 'node:fs';\n` +
      `const original = globalThis.fetch;\n` +
      `globalThis.fetch = (input, init) => {\n` +
      `  appendFileSync(${JSON.stringify(requests)}, new Request(input, init).url + '\\n');\n` +
      `  return original(input, init);\n` +
      `};\n`
  );
  const checked = await run(
    executable,
    ['--import', preload, CLI, file, '--json', '--cache-dir', cache],
    INSTALL
  );
  const lines = existsSync(requests) ? readFileSync(requests, 'utf8').split('\n').filter(Boolean) : [];
  return {checked, requests: lines};
}

function run(
  file: string,
  args: readonly string[],
  cwd: string
): Promise<{code: number | null; stdout: string; stderr: string}> {
  return new Promise(resolve => {
    execFile(file, args, {cwd}, (error, stdout, stderr) => {
      const code = error === null ? 0 : Number(error.code);
      resolve({code, stdout, stderr});
    });
  });
}
