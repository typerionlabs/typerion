import {execFile} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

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

const PACKAGE_DIR = fileURLToPath(new URL('../', import.meta.url));

const USAGE = 'Usage: npx @typerionlabs/check <notebook>.typerion.md [--json]\n';

const FIXTURES = new URL('../fixtures/', import.meta.url);

/*
 * Tests.
 */

describe('typerion-check', () => {
  it('prints that a clean notebook has no problems, and exits 0', async () => {
    expect(await runCheck(['clean.typerion.md'])).toEqual({
      code: 0,
      stdout: 'No problems in clean.typerion.md.\n',
      stderr: ''
    });
  });

  it('prints each error at its cell, line and column, in cell order, and exits 1', async () => {
    expect(await runCheck(['type-error.typerion.md'])).toEqual({
      code: 1,
      stdout: [
        "count:1:14 error Type 'string' is not assignable to type 'number'.",
        "total:2:23 error Cannot find module 'cell:nowhere' or its corresponding type declarations.",
        "total:4:14 error Type 'number' is not assignable to type 'string'.",
        '3 problems in type-error.typerion.md.',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  it('prints the same problems as JSON with `--json`, every key on every problem', async () => {
    const {code, stdout} = await runCheck(['type-error.typerion.md', '--json']);

    expect(code).toBe(1);
    expect(JSON.parse(stdout)).toEqual([
      {
        cell: 'count',
        line: 1,
        column: 14,
        severity: 'error',
        message: "Type 'string' is not assignable to type 'number'.",
        language: 'ts'
      },
      {
        cell: 'total',
        line: 2,
        column: 23,
        severity: 'error',
        message: "Cannot find module 'cell:nowhere' or its corresponding type declarations.",
        language: 'ts'
      },
      {
        cell: 'total',
        line: 4,
        column: 14,
        severity: 'error',
        message: "Type 'number' is not assignable to type 'string'.",
        language: 'ts'
      }
    ]);
  });

  it("points at the file's line when the file can't be read past it, with no cell", async () => {
    const {code, stdout} = await runCheck(['duplicate-names.typerion.md', '--json']);

    expect(code).toBe(1);
    expect(JSON.parse(stdout)).toEqual([
      {
        cell: null,
        line: 10,
        column: null,
        severity: 'error',
        message: 'Two cells are named "a".',
        language: null
      }
    ]);
  });

  it('checks real standard-library values instead of treating their imports as unchecked', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'typerion-library-check-'));
    const file = join(directory, 'gravity.typerion.md');
    const prefix =
      "---\ntyperion: 1\n---\n```ts {#use}\nimport {STANDARD_GRAVITY} from 'typerion:physics/constants';\n";
    try {
      writeFileSync(file, `${prefix}export const gravity: 9.80665 = STANDARD_GRAVITY;\n\`\`\`\n`);
      const valid = await runCheck([file, '--json']);
      expect(valid.code).toBe(0);
      expect(JSON.parse(valid.stdout)).toEqual([]);

      writeFileSync(file, `${prefix}export const gravity = STANDARD_GRAVITY.toUpperCase();\n\`\`\`\n`);
      const invalid = await runCheck([file, '--json']);
      expect(invalid.code).toBe(1);
      expect(JSON.parse(invalid.stdout)).toContainEqual(
        expect.objectContaining({cell: 'use', language: 'ts', severity: 'error'})
      );
    } finally {
      rmSync(directory, {recursive: true, force: true});
    }
  });

  it("says on stderr which node import it couldn't check, and passes the cells that use it", async () => {
    expect(await runCheck(['node-import.typerion.md', '--json'])).toEqual({
      code: 0,
      stdout: '[]\n',
      stderr: 'Not checked: imports typerion:examples/stars.\n'
    });
  });

  it("says which languages it doesn't check yet, and exits 0 for a warning alone", async () => {
    expect(await runCheck(['other-languages.typerion.md'])).toEqual({
      code: 0,
      stdout: [
        'other-languages.typerion.md:14 warning This ts block has no name, so it reads as text and nothing checks or runs it. Name it to make it a cell, as in ```ts {#name}.',
        '1 problem in other-languages.typerion.md.',
        ''
      ].join('\n'),
      stderr: 'Python types not checked yet.\nR syntax not checked yet.\n'
    });
  });

  it("exits 2 for a file it can't read, or for arguments it doesn't take", async () => {
    const missing = await runCheck(['nowhere.typerion.md']);
    const twoFiles = await runCheck(['clean.typerion.md', 'type-error.typerion.md']);
    const unknownFlag = await runCheck(['clean.typerion.md', '--yaml']);

    expect(missing.code).toBe(2);
    expect(missing.stderr).toMatch(/^Couldn't read nowhere\.typerion\.md: ENOENT/);
    expect([twoFiles.code, unknownFlag.code]).toEqual([2, 2]);
    expect(twoFiles.stderr).toBe(USAGE);
  });

  it('prints its usage on stdout for `--help`, and exits 0', async () => {
    expect(await runCheck(['--help'])).toEqual({code: 0, stdout: USAGE, stderr: ''});
  });

  it('runs as the bin of its packed tarball, installed offline, through its shebang', async () => {
    const installDir = mkdtempSync(join(tmpdir(), 'typerion-check-'));
    // The bundle is already built, so packing skips `prepack`'s rebuild.
    const packed = await runFile(
      'npm',
      ['pack', '--ignore-scripts', '--silent', '--pack-destination', installDir],
      PACKAGE_DIR
    );
    writeFileSync(join(installDir, 'package.json'), '{}');
    await runFile(
      'npm',
      ['install', '--offline', '--no-audit', '--no-fund', '--silent', join(installDir, packed.stdout.trim())],
      installDir
    );
    const bin = join(installDir, 'node_modules', '.bin', 'typerion-check');

    expect(await runFile(bin, ['type-error.typerion.md', '--json'], fileURLToPath(FIXTURES))).toMatchObject({
      code: 1,
      stderr: ''
    });
  });
});

/*
 * Helpers.
 */

/** @sideEffect Async: runs the built CLI in a child process, from the fixtures folder. */
function runCheck(args: readonly string[]): Promise<Run> {
  return runFile(process.execPath, [CLI, ...args], fileURLToPath(FIXTURES));
}

/** @sideEffect Async: runs `file` in a child process, from `cwd`. */
function runFile(file: string, args: readonly string[], cwd: string): Promise<Run> {
  return new Promise(resolve => {
    execFile(file, args, {cwd}, (error, stdout, stderr) => {
      resolve({code: error === null ? 0 : (error.code as number | null), stdout, stderr});
    });
  });
}
