import {existsSync, readdirSync, readFileSync} from 'node:fs';

import type {UserConfig} from 'vite-plus';
import {expect, test} from 'vitest';

/*
 * Constants.
 */

const REPO_ROOT = new URL('../../../', import.meta.url);

/** Outside any `src`, so it's loaded by its URL. */
const ROOT_CONFIG = new URL('vite.config.ts', REPO_ROOT);

/** Where the workspaces sit, each of whose configs the task runner may load. */
const WORKSPACE_DIRS = ['packages', 'apps', 'tools'] as const;

/** What `prepare` generates, which a fresh checkout doesn't have yet: Panda's plugin and its output. */
const GENERATED_IMPORT = /^import .* from '(@pandacss\/vite|#?styled-system\/.*|.*\/dist\/.*)';$/m;

/*
 * Tests.
 */

test("the local app's dev server and suites build the runtime's sandbox pages first, through the cached task", async () => {
  const {scripts} = JSON.parse(readFileSync(new URL('apps/local/package.json', REPO_ROOT), 'utf8')) as {
    scripts: Record<string, string>;
  };
  const {default: config} = (await import(ROOT_CONFIG.href)) as {default: UserConfig};

  expect([scripts.dev, scripts.test]).toEqual([
    'vp run typerion#local-dev-server',
    'vp run typerion#local-suites'
  ]);
  expect(config.run?.tasks).toMatchObject({
    'local-dev-server': {cwd: 'apps/local', dependsOn: ['@typerionlabs/runtime#build']},
    'local-suites': {cwd: 'apps/local', dependsOn: ['@typerionlabs/runtime#build']}
  });
});

test('a config that declares tasks loads nothing prepare generates, so a fresh checkout can run prepare', () => {
  const configs = ['vite.config.ts', ...listWorkspaceConfigs()].map(path => ({
    path,
    source: readFileSync(new URL(path, REPO_ROOT), 'utf8')
  }));
  const withTasks = configs.filter(({source}) => /^\s+run: \{/m.test(source));

  expect(withTasks.length).toBeGreaterThan(1);
  expect(withTasks.filter(({source}) => GENERATED_IMPORT.test(source)).map(({path}) => path)).toEqual([]);
});

/*
 * Helpers.
 */

function listWorkspaceConfigs(): readonly string[] {
  return WORKSPACE_DIRS.flatMap(dir =>
    readdirSync(new URL(`${dir}/`, REPO_ROOT))
      .map(name => `${dir}/${name}/vite.config.ts`)
      .filter(path => existsSync(new URL(path, REPO_ROOT)))
  );
}
