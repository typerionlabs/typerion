import {mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

import {readSandboxFile, SANDBOX_DIR} from '@typerionlabs/runtime/pages';
import {afterAll, beforeAll, expect, test} from 'vitest';

import {readSandboxPath} from '#/server/sandboxServer.ts';

/*
 * Constants.
 */

const SANDBOX_PORT = 5281;

/** A sibling of the build whose name starts with the build's own, which a prefix check would let in. */
const SIBLING_DIR = join(SANDBOX_DIR, '..', 'sandbox-x');

/*
 * Tests.
 */

beforeAll(() => {
  mkdirSync(SIBLING_DIR, {recursive: true});
  writeFileSync(join(SIBLING_DIR, 'escape.js'), 'export {};');
});

afterAll(() => {
  rmSync(SIBLING_DIR, {recursive: true, force: true});
});

test("a sandbox serves the path asked of a notebook's own name", () => {
  expect(readSandboxPath(`abc.localhost:${SANDBOX_PORT}`, '/runtime.html?parent=x', SANDBOX_PORT)).toBe(
    '/runtime.html'
  );
});

test("a request under the app's name, another host or port, or no host is refused", () => {
  for (const host of [
    `127.0.0.1:${SANDBOX_PORT}`,
    `localhost:${SANDBOX_PORT}`,
    `evil.example:${SANDBOX_PORT}`,
    'abc.localhost:1',
    undefined
  ]) {
    expect(readSandboxPath(host, '/runtime.html', SANDBOX_PORT)).toBeUndefined();
  }
});

test('a page of the build reads at the path the build wrote it', () => {
  expect(readSandboxFile('/runtime.html')?.contentType).toBe('text/html; charset=utf-8');
});

test('no other spelling of a page reads, and no path reaches outside the build', () => {
  for (const pathname of [
    '/RUNTIME.html',
    '/runtime%2Ehtml',
    '/runtime.html/',
    '/../sandbox-x/escape.js',
    '/..%2Fsandbox-x/escape.js'
  ]) {
    expect(readSandboxFile(pathname), pathname).toBeUndefined();
  }
});
