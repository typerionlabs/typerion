import {mkdtempSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';

import {expect, test} from 'vite-plus/test';

import {checkSandboxNeedsBuild} from '#/sandboxFreshness.ts';

/*
 * Constants.
 */

const OLD = new Date('2020-01-01T00:00:00Z');
const BUILT = new Date('2020-01-02T00:00:00Z');
const NEW = new Date('2020-01-03T00:00:00Z');

const INPUT_FILES = [
  'package.json',
  'bun.lock',
  'tsconfig.json',
  'tsconfig.base.json',
  'packages/runtime/package.json',
  'packages/runtime/tsconfig.json',
  'packages/runtime/vite.config.ts',
  'packages/runtime/src/sandbox/frameTheme.js',
  'packages/runtime/src/sandbox/r/setup.R',
  'packages/runtime/src/sandbox/r/worker.ts',
  'packages/format/package.json',
  'packages/format/src/index.ts',
  'packages/python/package.json',
  'packages/python/src/index.ts',
  'packages/ui/package.json',
  'packages/ui/src/palette.ts',
  'packages/ui/fonts/font.woff2',
  'tools/config/package.json',
  'tools/config/src/testPorts.ts',
  'tools/config/tsconfig.base.json'
];
const OUTPUT_FILES = ['runtime.html', 'view.html', 'display.html'];

/*
 * Tests.
 */

test('reuses a current sandbox', () => {
  withSandbox((root, sandbox) => expect(checkSandboxNeedsBuild(root, sandbox)).toBe(false));
});

test.each([
  'packages/runtime/src/sandbox/frameTheme.js',
  'packages/runtime/src/sandbox/r/setup.R',
  'packages/runtime/src/sandbox/r/worker.ts',
  'packages/runtime/vite.config.ts',
  'bun.lock',
  'packages/format/src/index.ts',
  'packages/python/src/index.ts',
  'packages/ui/fonts/font.woff2'
])('rebuilds when %s changes even though the sandbox exists', file => {
  withSandbox((root, sandbox) => {
    utimesSync(join(root, file), NEW, NEW);
    expect(checkSandboxNeedsBuild(root, sandbox)).toBe(true);
  });
});

test('rebuilds when a source is deleted', () => {
  withSandbox((root, sandbox) => {
    const directory = join(root, 'packages/runtime/src/sandbox/r');
    rmSync(join(directory, 'setup.R'));
    utimesSync(directory, NEW, NEW);
    expect(checkSandboxNeedsBuild(root, sandbox)).toBe(true);
  });
});

test('rebuilds when a source is added', () => {
  withSandbox((root, sandbox) => {
    const directory = join(root, 'packages/runtime/src/sandbox/r');
    writeFile(join(directory, 'new.R'));
    utimesSync(join(directory, 'new.R'), OLD, OLD);
    utimesSync(directory, NEW, NEW);
    expect(checkSandboxNeedsBuild(root, sandbox)).toBe(true);
  });
});

test('rebuilds when a sandbox page is missing', () => {
  withSandbox((root, sandbox) => {
    rmSync(join(sandbox, 'runtime.html'));
    expect(checkSandboxNeedsBuild(root, sandbox)).toBe(true);
  });
});

test('reports missing build inputs instead of treating them as fresh', () => {
  withSandbox((root, sandbox) => {
    rmSync(join(root, 'bun.lock'));
    expect(() => checkSandboxNeedsBuild(root, sandbox)).toThrow();
  });
});

/*
 * Helpers.
 */

/** @sideEffect Creates an input or output file. */
function writeFile(path: string): void {
  mkdirSync(dirname(path), {recursive: true});
  writeFileSync(path, '');
}

/** @sideEffect Sets file and directory timestamps. */
function setTreeTime(path: string, time: Date): void {
  if (statSync(path).isDirectory()) {
    for (const name of readdirSync(path)) {
      setTreeTime(join(path, name), time);
    }
  }
  utimesSync(path, time, time);
}

/** @sideEffect Creates and removes a temporary source tree and sandbox. */
function withSandbox(run: (root: string, sandbox: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'sandbox-freshness-'));
  const sandbox = join(root, 'packages/runtime/dist/sandbox');
  try {
    for (const file of INPUT_FILES) {
      writeFile(join(root, file));
    }
    for (const file of OUTPUT_FILES) {
      writeFile(join(sandbox, file));
    }
    setTreeTime(root, OLD);
    setTreeTime(sandbox, BUILT);
    run(root, sandbox);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
}
