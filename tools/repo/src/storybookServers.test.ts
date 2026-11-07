import {readFileSync} from 'node:fs';

import {expect, test} from 'vitest';

import {computeLeafIndexUrls, computeRefsEnv, STORYBOOK_SERVERS} from '#/storybookServers.ts';

/*
 * Constants.
 */

const REPO_ROOT = new URL('../../../', import.meta.url);

/** A `storybook` script's port, such as `storybook dev --host 127.0.0.1 --port 6006`. */
const PORT_FLAG = /--port (\d+)/;

/*
 * Tests.
 */

test("each Storybook's port is the one its workspace's own script sets", () => {
  const scriptPorts = ['packages/ui', 'packages/editor', 'tools/storybook'].map(dir => readScriptPort(dir));
  const [composed, ...leaves] = STORYBOOK_SERVERS.map(server => server.port);
  expect([...leaves, composed]).toEqual(scriptPorts);
});

test("on this machine alone, each ref is the workspace's Storybook on the loopback", () => {
  expect(JSON.parse(computeRefsEnv(undefined).TYPERION_STORYBOOK_REFS ?? '')).toEqual({
    ui: {title: 'UI', url: 'http://127.0.0.1:6006'},
    editor: {title: 'Editor', url: 'http://127.0.0.1:6007'}
  });
});

test('with the tailnet served, each ref is its tailnet URL, which every device reaches', () => {
  expect(JSON.parse(computeRefsEnv('https://mac.tail1234.ts.net').TYPERION_STORYBOOK_REFS ?? '')).toEqual({
    ui: {title: 'UI', url: 'https://mac.tail1234.ts.net:6006'},
    editor: {title: 'Editor', url: 'https://mac.tail1234.ts.net:6007'}
  });
});

test('the composed Storybook waits for every workspace’s index', () => {
  expect(computeLeafIndexUrls()).toEqual([
    'http://127.0.0.1:6006/index.json',
    'http://127.0.0.1:6007/index.json'
  ]);
});

/*
 * Helpers.
 */

function readScriptPort(workspaceDir: string): number {
  const {scripts} = JSON.parse(readFileSync(new URL(`${workspaceDir}/package.json`, REPO_ROOT), 'utf8')) as {
    scripts: Record<string, string>;
  };
  return Number(PORT_FLAG.exec(scripts.storybook ?? '')?.[1]);
}
