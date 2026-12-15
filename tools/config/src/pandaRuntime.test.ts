import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';

import {afterAll, expect, test} from 'vite-plus/test';

import {shareAppPandaRuntime} from '#/pandaRuntime.ts';

/*
 * Constants.
 */

const ROOT = mkdtempSync(join(tmpdir(), 'panda-runtime-'));

const APP_DIR = join(ROOT, 'app/styled-system');

const PACKAGE_CONDITIONS = join(ROOT, 'packages/ui/styled-system/css/conditions.js');

const BODY = "export const breakpointKeys = ['base'];\n";

const CONTAINER_CONDITIONS = ['@/split', '@/splitDown', '@article/split', '@article/splitDown'];

/*
 * Tests.
 */

afterAll(() => {
  rmSync(ROOT, {recursive: true, force: true});
});

test("a package's runtime resolves to the app's, whose conditions cover it", async () => {
  writeRuntime(PACKAGE_CONDITIONS, '@typerionlabs/ui', ['_hover', '@/split']);
  writeRuntime(join(APP_DIR, 'css/conditions.js'), '..', ['_hover', '@/split', '_foldWide']);
  expect(await resolveFromPackage()).toBe(join(APP_DIR, 'css/conditions.js'));
});

test('an app missing a condition the package knows fails, naming it', async () => {
  writeRuntime(PACKAGE_CONDITIONS, '@typerionlabs/ui', ['_hover', '@/split']);
  writeRuntime(join(APP_DIR, 'css/conditions.js'), '..', ['_hover']);
  await expect(resolveFromPackage()).rejects.toThrow('lacks the conditions @/split');
});

test('a runtime that differs in more than its conditions fails', async () => {
  writeRuntime(PACKAGE_CONDITIONS, '@typerionlabs/ui', ['_hover']);
  writeRuntime(join(APP_DIR, 'css/conditions.js'), '..', ['_hover'], 'export const breakpointKeys = [];\n');
  await expect(resolveFromPackage()).rejects.toThrow('in more than its condition names');
});

test('the bundled conditions answer every lookup as the full set does', async () => {
  const known = ['_hover', 'base', ...CONTAINER_CONDITIONS];
  const lookup = await importCompacted(known);
  const unknown = ['@article/wide', '@pageBar/split', '@/split/wide', '@split', 'split', '/split', ''];
  expect(known.filter(name => !lookup.has(name))).toEqual([]);
  expect(unknown.filter(name => lookup.has(name))).toEqual([]);
});

test('container conditions that are not every container with every size fail', async () => {
  await expect(importCompacted(['_hover', ...CONTAINER_CONDITIONS.slice(1)])).rejects.toThrow(
    "aren't every container with every size"
  );
});

/*
 * Helpers.
 */

/** @sideEffect Writes a generated-style `conditions.js` at `path`. */
function writeRuntime(
  path: string,
  helpersFrom: string,
  conditions: readonly string[],
  body: string = BODY
): void {
  mkdirSync(dirname(path), {recursive: true});
  writeFileSync(
    path,
    `import { withoutSpace } from '${helpersFrom}/helpers';\n\nconst conditions = /* @__PURE__ */ new Set(/* @__PURE__ */ "${conditions.join(',')}".split(','))\n${body}`
  );
}

/** Resolves the package's `./conditions` import through a fresh plugin, as the bundler would. */
async function resolveFromPackage(): Promise<unknown> {
  const plugin = shareAppPandaRuntime(APP_DIR);
  const resolveId = plugin.resolveId as unknown as (
    this: unknown,
    source: string,
    importer: string,
    options: object
  ) => Promise<unknown>;
  return resolveId.call({resolve: async () => ({id: PACKAGE_CONDITIONS})}, './conditions', 'css.js', {});
}

/** The `conditions` set of a runtime knowing `conditions`, as the plugin bundles it. */
async function importCompacted(conditions: readonly string[]): Promise<ReadonlySet<string>> {
  const styledSystem = join(ROOT, `compacted-${conditions.length}/styled-system`);
  const file = join(styledSystem, 'css/conditions.js');
  writeRuntime(file, '..', conditions, 'export {conditions};\n');
  writeFileSync(join(styledSystem, 'helpers.js'), 'export const withoutSpace = text => text;\n');
  const transform = shareAppPandaRuntime(APP_DIR).transform as unknown as (
    code: string,
    id: string
  ) => string;
  writeFileSync(file, transform(readFileSync(file, 'utf8'), file));
  const runtime = (await import(file)) as {readonly conditions: ReadonlySet<string>};
  return runtime.conditions;
}
