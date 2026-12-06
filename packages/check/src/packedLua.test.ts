import {execFile} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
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

  it('reports the same offline package failure in JSON and text, even after an online check', async () => {
    const source = cases.find(item => item.name === 'package-declared')!.source;
    const file = join(INSTALL, 'offline.typerion.md');
    writeFileSync(file, source);
    const online = await run(executable, [CLI, file, '--json', '--cache-dir', CACHE], INSTALL);
    expect(online.code).toBe(0);
    for (const format of ['json', 'text']) {
      const args = ['--import', OFFLINE, CLI, file, '--cache-dir', CACHE];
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

  it('keeps scalar and aggregate calls out of table-function probes', async () => {
    const file = join(INSTALL, 'functions.typerion.md');
    writeFileSync(
      file,
      '---\ntyperion: 1\n---\n```sql {#query}\nselect round(sum(i)), sum(i) from range(3) as t(i)\n```\n'
    );
    const checked = await run(executable, [CLI, file, '--json', '--cache-dir', CACHE], INSTALL);
    expect(checked).toEqual({code: 0, stdout: '[]\n', stderr: ''});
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
