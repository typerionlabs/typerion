import {execFile} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';

import {CHECK_CODES} from '@typerionlabs/compiler/check';
import type {CheckCode, Problem} from '@typerionlabs/compiler/check';
import {CHECKER_CODES} from '@typerionlabs/compiler/run-problems';
import {CELL_LANGUAGES} from '@typerionlabs/format/languages';
import {FORMAT_SPEC} from '@typerionlabs/format/spec';
import * as v from 'valibot';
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

const PACKAGE_DIR = fileURLToPath(new URL('../', import.meta.url));

const FIXTURES = new URL('../fixtures/', import.meta.url);

/** It downloads webR the first time, about 21 MB, so it runs only with `TYPERION_CHECK_WEBR=1`. */
const IS_WEBR_RUN = process.env.TYPERION_CHECK_WEBR === '1';

const WEBR_RUN_MS = 120_000;

const WEBR_FILE_NAMES = ['webr.mjs', 'webr-worker.js', 'R.js', 'R.wasm', 'libRblas.so', 'libRlapack.so'];

/** A `fetch` that always fails, so a check reads only what it has, as it does offline. */
const OFFLINE = 'data:text/javascript,globalThis.fetch=async()=>{throw new TypeError("offline")}';

/** A checker's own code: TypeScript's number, or ty's or the Lua analyzer's name after its prefix. */
const CHECKER_CODE = new RegExp(
  `^(?:ts\\d+|(?:${[CHECKER_CODES.python.prefix, CHECKER_CODES.lua.prefix].join('|')})[a-z0-9-]+)$`
);

const LOCATION_SCHEMA = v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1)));

/** The `--json` output, strictly: every key on every problem, and nothing else. */
const PROBLEMS_SCHEMA = v.array(
  v.strictObject({
    cell: v.nullable(v.pipe(v.string(), v.nonEmpty())),
    line: LOCATION_SCHEMA,
    column: LOCATION_SCHEMA,
    severity: v.picklist(['error', 'warning', 'info']),
    message: v.pipe(v.string(), v.nonEmpty()),
    language: v.nullable(v.picklist(CELL_LANGUAGES)),
    code: v.custom<CheckCode>(
      code => typeof code === 'string' && (CHECK_CODES.includes(code as CheckCode) || CHECKER_CODE.test(code))
    )
  })
);

/**
 * The notebooks the package was validated with before its first publish, one for each kind of
 * problem, and the codes their problems carry when checked offline.
 */
const BROKEN_NOTEBOOKS = [
  {file: 'broken/bad-version.typerion.md', codes: ['newer-version']},
  {file: 'broken/cycle.typerion.md', codes: ['import-from-below', 'ts7022', 'ts7022']},
  {file: 'broken/lua-below.typerion.md', codes: ['import-from-below']},
  {
    file: 'broken/lua-syntax.typerion.md',
    codes: ['lua-syntax-error', 'lua-syntax-error', 'lua-syntax-error']
  },
  {file: 'broken/lua-type.typerion.md', codes: ['lua-assign-type-mismatch']},
  {file: 'broken/luarocks-missing.typerion.md', codes: ['lua-unresolved-require', 'luarocks-network']},
  {file: 'broken/not-notebook.typerion.md', codes: ['missing-front-matter']},
  {file: 'broken/npm-missing.typerion.md', codes: ['package-unreachable']},
  {file: 'broken/py-below.typerion.md', codes: ['import-from-below']},
  {file: 'broken/py-syntax.typerion.md', codes: ['ty-invalid-syntax', 'ty-invalid-syntax']},
  {file: 'broken/pypi-missing.typerion.md', codes: ['pypi-unlocked']},
  {file: 'broken/r-below.typerion.md', codes: ['import-from-below']},
  {file: 'broken/sql-below.typerion.md', codes: ['sql-table']},
  {file: 'broken/sql-extension.typerion.md', codes: ['sql-capability']},
  {file: 'broken/sql-problem.typerion.md', codes: ['sql-table']},
  {file: 'broken/ts-below.typerion.md', codes: ['import-from-below']},
  {file: 'broken/ts-syntax.typerion.md', codes: ['ts1109']},
  {file: 'duplicate-names.typerion.md', codes: ['duplicate-cell-name']},
  {file: 'type-error.typerion.md', codes: ['ts2322', 'ts2307', 'ts2322']},
  {file: 'r-error.typerion.md', codes: ['ts2322', 'ts2322']},
  {file: 'other-languages.typerion.md', codes: ['unnamed-cell-fence', 'ty-invalid-assignment']},
  {file: 'node-import.typerion.md', codes: []},
  {
    file: 'sql-limits.typerion.md',
    codes: ['sql-capability', 'sql-capability', 'sql-capability', 'sql-capability', 'ts2322']
  },
  {file: 'fragment-links.typerion.md', codes: ['text-fragment-link']}
] as const;

/** The README's table of every code besides a checker's own, up to the blank line that ends it. */
const README_CODE_TABLE = /^Every other code is one of these:\n\n((?:\|.*\n)+)/m;

const HOME_PATH = /\/Users\/|(?<![\w/])\/home\/[^./\s][^/\s]*\/|C:\\Users\\/;
const PACKAGES_DIR = fileURLToPath(new URL('../../', import.meta.url));
const VENDORED_FOLDERS = ['src/vendor', 'fonts'];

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

  it('reports SQL browser limits on the authored line and column, in cell order', async () => {
    const checked = await runCheck(['sql-limits.typerion.md', '--json']);
    expect(checked.code).toBe(1);
    expect(checked.stderr).toBe('');
    expect(JSON.parse(checked.stdout)).toMatchObject([
      {
        cell: 'extension',
        line: 2,
        column: 8,
        language: 'sql',
        message: "ST_Area needs DuckDB's spatial extension, which isn't available in the browser."
      },
      {
        cell: 'install',
        line: 2,
        column: 3,
        language: 'sql',
        message: "SQL cells can't install or load DuckDB extensions. JSON and CSV reading are built in."
      },
      {
        cell: 'parquet',
        line: 2,
        column: 6,
        language: 'sql',
        message:
          "Parquet files can't be read in SQL cells. Put the table in a data cell, or read the file in a Python cell and query that cell."
      },
      {
        cell: 'url',
        line: 2,
        column: 16,
        language: 'sql',
        message:
          "SQL cells can't read from a URL. Put the table in a data cell, or, if the site allows browser access, fetch it in a Python or TypeScript cell and query that cell."
      },
      {cell: 'last', line: 1, language: 'ts'}
    ]);
  });

  it.each([
    {name: 'Node', executable: process.execPath},
    {name: 'Bun', executable: 'bun'}
  ])('reports a dead fragment without failing under $name', async ({executable}) => {
    const checked = await runFile(
      executable,
      [CLI, 'fragment-links.typerion.md', '--json'],
      fileURLToPath(FIXTURES)
    );
    expect(checked.code).toBe(0);
    expect(checked.stderr).toBe('');
    expect(JSON.parse(checked.stdout)).toEqual([
      {
        cell: 'links',
        line: null,
        column: null,
        severity: 'warning',
        language: 'md',
        code: 'text-fragment-link',
        message:
          'Cell "links" links to "#missing", but no heading or anchor with that name exists in this notebook.'
      }
    ]);
  });

  it.each([
    {name: 'Node', executable: process.execPath},
    {name: 'Bun', executable: 'bun'}
  ])('reports pandas and NumPy API errors without executing cells under $name', async ({executable}) => {
    const checked = await runFile(
      executable,
      [CLI, 'scientific-errors.typerion.md', '--json'],
      fileURLToPath(FIXTURES)
    );
    expect(checked.code).toBe(1);
    expect(checked.stderr).toBe('');
    expect(JSON.parse(checked.stdout)).toMatchObject([
      {cell: 'frame', line: 3, language: 'py', severity: 'error'},
      {cell: 'array', line: 2, language: 'py', severity: 'error'},
      {cell: 'function', line: 2, language: 'py', severity: 'error'}
    ]);
  });

  it('rejects a table cell’s readout without its own view shell', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'typerion-view-check-'));
    const file = join(directory, 'mortgage.typerion.md');
    try {
      writeFileSync(
        file,
        "---\ntyperion: 1\ntitle: Mortgages\n---\n```ts {#comparison}\nimport {table, readout} from 'typerion:view';\ntable([{Measure: 'Monthly payment', 'Option A': '$2,462.87'}]);\nreadout('Option B costs $858.77 more per month');\n```\n"
      );
      const {code, stdout} = await runCheck([file, '--json']);
      expect(code).toBe(1);
      expect(JSON.parse(stdout)).toContainEqual(
        expect.objectContaining({
          cell: 'comparison',
          severity: 'error',
          line: 1,
          column: 16
        })
      );
    } finally {
      rmSync(directory, {recursive: true, force: true});
    }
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
        language: 'ts',
        code: 'ts2322'
      },
      {
        cell: 'total',
        line: 2,
        column: 23,
        severity: 'error',
        message: "Cannot find module 'cell:nowhere' or its corresponding type declarations.",
        language: 'ts',
        code: 'ts2307'
      },
      {
        cell: 'total',
        line: 4,
        column: 14,
        severity: 'error',
        message: "Type 'number' is not assignable to type 'string'.",
        language: 'ts',
        code: 'ts2322'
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
        language: null,
        code: 'duplicate-cell-name'
      }
    ]);
  });

  it('checks real standard-library values instead of treating their imports as unchecked', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'typerion-library-check-'));
    const file = join(directory, 'gravity.typerion.md');
    const prefix =
      "---\ntyperion: 1\n---\n```ts {#use}\nimport {STANDARD_GRAVITY} from 'typerion:constants/physics';\n";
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
      stderr: 'Not checked: imports typerion:examples/missing.\n'
    });
  });

  it('says once on stderr that diagrams are not checked, in both outputs, and still exits 0', async () => {
    expect(await runCheck(['diagram.typerion.md'])).toEqual({
      code: 0,
      stdout: 'No problems in diagram.typerion.md.\n',
      stderr: 'Not checked: diagrams.\n'
    });
    expect(await runCheck(['diagram.typerion.md', '--json'])).toEqual({
      code: 0,
      stdout: '[]\n',
      stderr: 'Not checked: diagrams.\n'
    });
  });

  it("prints a Python cell's type errors in ty's words with the rule, in cell order, and exits 1", async () => {
    expect(await runCheck(['other-languages.typerion.md'])).toEqual({
      code: 1,
      stdout: [
        'other-languages.typerion.md:10 warning This ts block has no name, so it reads as text and nothing checks or runs it. Name it to make it a cell, as in ```ts {#name}.',
        'shout:1:14 error Object of type `Literal["four"]` is not assignable to `int` (invalid-assignment)',
        '2 problems in other-languages.typerion.md.',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  it("refuses a webR in this user's cache that no longer matches its pin, and exits 2", async () => {
    const home = mkdtempSync(join(tmpdir(), 'typerion-home-'));
    const cacheRoot = join(home, 'cache');
    const cacheDir = join(cacheRoot, 'webr-0.6.0');
    try {
      mkdirSync(cacheDir, {recursive: true});
      for (const name of WEBR_FILE_NAMES) {
        writeFileSync(join(cacheDir, name), 'changed');
      }
      const {code, stdout, stderr} = await runCheck(['r-error.typerion.md', '--cache-dir', cacheRoot]);

      expect({code, stdout}).toEqual({code: 2, stdout: ''});
      expect(stderr).toMatch(
        /^Couldn't check r-error\.typerion\.md: webR's webr\.mjs doesn't match the hash check pins \([0-9a-f]{64}\)\. Delete .+ and run again\.\n$/
      );
      expect(stderr).toContain(cacheDir);
    } finally {
      rmSync(home, {recursive: true, force: true});
    }
  });

  it.runIf(IS_WEBR_RUN)(
    "prints each R cell's syntax error in R's words, in cell order, and exits 1",
    async () => {
      const {code, stdout} = await runCheck(['r-error.typerion.md']);
      const json = await runCheck(['r-error.typerion.md', '--json']);

      expect(v.parse(PROBLEMS_SCHEMA, JSON.parse(json.stdout)).map(problem => problem.code)).toEqual([
        'ts2322',
        'r-syntax-error',
        'ts2322'
      ]);
      expect({code, stdout}).toEqual({
        code: 1,
        stdout: [
          "count:1:14 error Type 'string' is not assignable to type 'number'.",
          'fit:1:12 error unexpected end of input',
          "total:1:14 error Type 'number' is not assignable to type 'string'.",
          '3 problems in r-error.typerion.md.',
          ''
        ].join('\n')
      });
    },
    WEBR_RUN_MS
  );

  it("exits 2 for a file it can't read, or for arguments it doesn't take", async () => {
    const missing = await runCheck(['nowhere.typerion.md']);
    const twoFiles = await runCheck(['clean.typerion.md', 'type-error.typerion.md']);
    const unknownFlag = await runCheck(['clean.typerion.md', '--yaml']);

    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain('ENOENT');
    expect(missing.stderr.match(/nowhere\.typerion\.md/g)).toEqual(['nowhere.typerion.md']);
    expect(missing.stderr.trim().split('\n')).toHaveLength(1);
    expect([twoFiles.code, unknownFlag.code]).toEqual([2, 2]);
    expect(twoFiles.stderr).toContain('Usage:');
  });

  it('prints the package version and exits without checking a notebook', async () => {
    const {version} = JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8')) as {
      readonly version: string;
    };
    expect(await runCheck(['--version'])).toEqual({code: 0, stdout: `${version}\n`, stderr: ''});
  });

  it('resolves a relative cache override against the working directory', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'typerion-cli-cache-'));
    try {
      const notebook = fileURLToPath(new URL('clean.typerion.md', FIXTURES));
      const checked = await runFile(process.execPath, [CLI, notebook, '--cache-dir', 'cache'], directory);
      expect(checked.code).toBe(0);
      expect(readdirSync(join(directory, 'cache')).toSorted()).toEqual([
        'npm-types',
        'package-files',
        'pinned'
      ]);
    } finally {
      rmSync(directory, {recursive: true, force: true});
    }
  });

  it('names an unwritable override and exits 2 instead of skipping the cache', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'typerion-cli-cache-'));
    const file = join(directory, 'file');
    writeFileSync(file, 'occupied');
    const cacheRoot = join(file, 'cache');
    try {
      const checked = await runCheck(['clean.typerion.md', '--cache-dir', cacheRoot]);
      expect(checked.code).toBe(2);
      expect(checked.stdout).toBe('');
      expect(checked.stderr.split(cacheRoot)).toHaveLength(2);
      expect(checked.stderr).toContain('ENOTDIR');
      expect(checked.stderr).not.toContain('Error:');
      expect(checked.stderr.trim().split('\n')).toHaveLength(1);
    } finally {
      rmSync(directory, {recursive: true, force: true});
    }
  });

  it.each([['--cache-dir'], ['--cache-dir', '--json'], ['--cache-dir', 'one', '--cache-dir', 'two']])(
    'rejects an invalid cache override: %s',
    async (...args) => {
      expect((await runCheck(['clean.typerion.md', ...args])).code).toBe(2);
    }
  );

  it('runs as the bin of its packed tarball, installed offline, through its shebang', async () => {
    const installDir = mkdtempSync(join(tmpdir(), 'typerion-check-'));
    try {
      // The bundle is already built, so packing skips `prepack`'s rebuild.
      const packed = await runFile(
        'npm',
        ['pack', '--ignore-scripts', '--silent', '--pack-destination', installDir],
        PACKAGE_DIR
      );
      writeFileSync(join(installDir, 'package.json'), '{}');
      await runFile(
        'npm',
        [
          'install',
          '--offline',
          '--no-audit',
          '--no-fund',
          '--silent',
          join(installDir, packed.stdout.trim())
        ],
        installDir
      );
      const bin = join(installDir, 'node_modules', '.bin', 'typerion-check');

      expect(await runFile(bin, ['type-error.typerion.md', '--json'], fileURLToPath(FIXTURES))).toMatchObject(
        {
          code: 1,
          stderr: ''
        }
      );
      const sql = await runFile(bin, ['sql-limits.typerion.md', '--json'], fileURLToPath(FIXTURES));
      expect(sql).toMatchObject({code: 1, stderr: ''});
      expect(JSON.parse(sql.stdout)).toContainEqual(
        expect.objectContaining({
          cell: 'extension',
          message: "ST_Area needs DuckDB's spatial extension, which isn't available in the browser."
        })
      );
    } finally {
      rmSync(installDir, {recursive: true, force: true});
    }
  });

  it('keeps home paths out of every packed file and vendored binary', async () => {
    const packed = await runFile('npm', ['pack', '--dry-run', '--ignore-scripts', '--json'], PACKAGE_DIR);
    const manifest = JSON.parse(packed.stdout) as {readonly files: readonly {readonly path: string}[]}[];
    const packedFiles = manifest.flatMap(({files}) => files.map(({path}) => join(PACKAGE_DIR, path)));
    const vendorDirs = readdirSync(PACKAGES_DIR, {withFileTypes: true})
      .filter(entry => entry.isDirectory())
      .flatMap(entry => VENDORED_FOLDERS.map(folder => join(PACKAGES_DIR, entry.name, folder)))
      .filter(directory => existsSync(directory));
    const vendorFiles = vendorDirs.flatMap(directory =>
      readdirSync(directory, {recursive: true, withFileTypes: true})
        .filter(entry => entry.isFile())
        .map(entry => join(entry.parentPath, entry.name))
    );
    const leaked = [...packedFiles, ...vendorFiles].filter(file =>
      HOME_PATH.test(readFileSync(file).toString('latin1'))
    );
    expect(leaked).toEqual([]);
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

describe('problem codes', () => {
  it.each(BROKEN_NOTEBOOKS)('gives each problem of $file its code', async ({file, codes}) => {
    const {stdout} = await runFile(
      process.execPath,
      ['--import', OFFLINE, CLI, file, '--json'],
      fileURLToPath(FIXTURES)
    );

    expect(v.parse(PROBLEMS_SCHEMA, JSON.parse(stdout)).map(problem => problem.code)).toEqual(codes);
  });

  it('lists in the README each code a problem can carry besides a checker’s own', () => {
    const readme = readFileSync(join(PACKAGE_DIR, 'README.md'), 'utf8');
    const table = README_CODE_TABLE.exec(readme)?.[1] ?? '';
    const listed = [...table.matchAll(/`([a-z0-9-]+)`/g)].map(match => match[1]);

    expect(listed.toSorted()).toEqual([...CHECK_CODES].toSorted());
  });

  it('needs a known code on every problem, or the type check fails', () => {
    // @ts-expect-error A problem without a code.
    const uncoded: Problem = {
      cell: null,
      line: null,
      column: null,
      severity: 'error',
      message: 'x',
      language: null
    };
    // @ts-expect-error A code no table lists.
    const unknown: Problem = {...uncoded, code: 'made-up'};

    expect(v.safeParse(PROBLEMS_SCHEMA, [uncoded, unknown]).success).toBe(false);
  });
});

/*
 * Helpers.
 */

/**
 * @sideEffect Async: runs the built CLI in a child process, from the fixtures folder, with `env` over
 * this process's environment.
 */
function runCheck(args: readonly string[], env: Readonly<Record<string, string>> = {}): Promise<Run> {
  return runFile(process.execPath, [CLI, ...args], fileURLToPath(FIXTURES), env);
}

/** @sideEffect Runs `file` from `cwd`, with an isolated CLI cache removed when it exits. */
function runFile(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Readonly<Record<string, string>> = {}
): Promise<Run> {
  const needsCache =
    !args.includes('--cache-dir') && (args.includes(CLI) || basename(file) === 'typerion-check');
  const cacheDir = needsCache ? mkdtempSync(join(tmpdir(), 'typerion-cli-cache-')) : undefined;
  const runArgs = cacheDir === undefined ? args : [...args, '--cache-dir', cacheDir];
  return new Promise<Run>(resolve => {
    execFile(file, runArgs, {cwd, env: {...process.env, ...env}}, (error, stdout, stderr) => {
      resolve({code: error === null ? 0 : (error.code as number | null), stdout, stderr});
    });
  }).finally(() => {
    if (cacheDir !== undefined) {
      rmSync(cacheDir, {recursive: true, force: true});
    }
  });
}
