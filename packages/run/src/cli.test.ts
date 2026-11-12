import {execFile} from 'node:child_process';
import {readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {FORMAT_SPEC} from '@typerionlabs/format/spec';
import {describe, expect, it} from 'vite-plus/test';

/*
 * Types.
 */

type Run = {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
};

/*
 * Constants.
 */

/** The bundle `globalSetup.ts` builds. */
const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

const DIST_DIR = fileURLToPath(new URL('../dist/', import.meta.url));

const FIXTURES_DIR = fileURLToPath(new URL('../fixtures/', import.meta.url));

const USAGE = 'Usage: npx @typerionlabs/run <notebook>.typerion.md [--json] [--timeout=<seconds>]\n';

/*
 * Tests.
 */

describe('typerion-run', () => {
  it('prints the usage with `--help`, and exits 0', async () => {
    expect(await runCli(['--help'])).toEqual({code: 0, stdout: USAGE, stderr: ''});
  });

  it.each([
    [[]],
    [['a.typerion.md', 'b.typerion.md']],
    [['a.typerion.md', '--watch']],
    [['a.typerion.md', '--timeout=soon']],
    [['a.typerion.md', '--timeout=0x10']],
    [['a.typerion.md', '--timeout=99999999']],
    [['a.typerion.md', '--timeout=60', '--timeout=10']]
  ])('prints the usage for %j, and exits 2', async args => {
    expect(await runCli(args)).toEqual({code: 2, stdout: '', stderr: USAGE});
  });

  it("says it couldn't read a missing file, and exits 2", async () => {
    const {code, stderr} = await runCli(['missing.typerion.md']);
    expect(code).toBe(2);
    expect(stderr).toMatch(/^Couldn't read missing\.typerion\.md: /);
  });

  it('prints the check’s problems for a notebook with an error, runs nothing, and exits 1', async () => {
    expect(await runCli(['type-error.typerion.md'])).toEqual({
      code: 1,
      stdout: [
        "count:1:14 error Type 'string' is not assignable to type 'number'.",
        '1 problem in type-error.typerion.md.',
        'Nothing ran.',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  it('prints the same report as JSON with `--json`', async () => {
    const {code, stdout} = await runCli(['type-error.typerion.md', '--json']);
    expect(code).toBe(1);
    expect(JSON.parse(stdout)).toMatchObject({
      notebook: 'type-error.typerion.md',
      ok: false,
      cells: [],
      problems: [{cell: 'count', line: 1, column: 14, severity: 'error'}]
    });
  });
  it('ships without the format specification, whose `?raw` text only a bundler can load', () => {
    const title = FORMAT_SPEC.split('\n', 1)[0] ?? '';
    const bundled = readdirSync(DIST_DIR, {recursive: true, encoding: 'utf8'})
      .filter(file => file.endsWith('.js') || file.endsWith('.mjs'))
      .filter(file => readFileSync(`${DIST_DIR}${file}`, 'utf8').includes(title));
    expect(title).toMatch(/^# /);
    expect(bundled).toEqual([]);
  });
});

/*
 * Helpers.
 */

/** @sideEffect Runs the bundled CLI in the fixtures directory. */
async function runCli(args: readonly string[]): Promise<Run> {
  return new Promise(resolve => {
    execFile(process.execPath, [CLI, ...args], {cwd: FIXTURES_DIR}, (error, stdout, stderr) => {
      resolve({code: error === null ? 0 : (error.code as number | null), stdout, stderr});
    });
  });
}
