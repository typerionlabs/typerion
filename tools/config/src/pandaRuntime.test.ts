import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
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
