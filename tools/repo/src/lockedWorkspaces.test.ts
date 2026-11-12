import {globSync, readFileSync} from 'node:fs';

import {expect, test} from 'vitest';

import {listLockDifferences} from '#/lockedWorkspaces.ts';

/*
 * Constants.
 */

const REPO_ROOT = new URL('../../../', import.meta.url);

/** A lock as bun writes it, trailing commas included, for one member. */
const LOCK = `{
  "lockfileVersion": 2,
  "workspaces": {
    "apps/local": {
      "name": "@typerionlabs/local",
      "dependencies": {
        "@typerionlabs/editor": "workspace:*",
      },
      "devDependencies": {
        "@typerionlabs/compiler": "workspace:*",
      },
    },
  },
}
`;

/*
 * Tests.
 */

test('a lock that records each member as its package.json declares it has no differences', () => {
  const members = new Map([
    [
      'apps/local',
      {
        dependencies: {'@typerionlabs/editor': 'workspace:*'},
        devDependencies: {'@typerionlabs/compiler': 'workspace:*'}
      }
    ]
  ]);

  expect(listLockDifferences(members, LOCK)).toEqual([]);
});

test('a dependency a member moved and one it added are named, as a frozen install never would', () => {
  // As the local app did: the compiler moved out of devDependencies, and valibot came in.
  const members = new Map([
    [
      'apps/local',
      {
        dependencies: {
          '@typerionlabs/compiler': 'workspace:*',
          '@typerionlabs/editor': 'workspace:*',
          valibot: '1.5.0'
        }
      }
    ]
  ]);

  expect(listLockDifferences(members, LOCK)).toEqual([
    "apps/local: @typerionlabs/compiler is in package.json's dependencies as workspace:*, and not in bun.lock's.",
    "apps/local: valibot is in package.json's dependencies as 1.5.0, and not in bun.lock's.",
    "apps/local: @typerionlabs/compiler is in bun.lock's devDependencies as workspace:*, and not in package.json's."
  ]);
});

test('a member the lock lacks, and a lock entry no member declares, are named', () => {
  const members = new Map([['packages/new', {dependencies: {valibot: '1.5.0'}}]]);

  expect(listLockDifferences(members, LOCK)).toEqual([
    'apps/local: bun.lock records a member no package.json declares.',
    'packages/new: bun.lock has no entry for this member.'
  ]);
});

test("bun.lock records every workspace member's dependencies as its package.json declares them", () => {
  expect(listLockDifferences(readMembers(), readRepoFile('bun.lock'))).toEqual([]);
});

/*
 * Helpers.
 */

/** The root and every workspace member, by its path from the root. */
function readMembers(): ReadonlyMap<string, Record<string, Record<string, string>>> {
  const {workspaces} = JSON.parse(readRepoFile('package.json')) as {workspaces: readonly string[]};
  const paths = globSync(
    workspaces.map(pattern => `${pattern}/package.json`),
    {cwd: REPO_ROOT}
  ).map(path => path.replace(/\/?package\.json$/, ''));
  return new Map(['', ...paths].map(path => [path, readManifest(path)]));
}

function readManifest(path: string): Record<string, Record<string, string>> {
  return JSON.parse(readRepoFile(path === '' ? 'package.json' : `${path}/package.json`)) as Record<
    string,
    Record<string, string>
  >;
}

function readRepoFile(path: string): string {
  return readFileSync(new URL(path, REPO_ROOT), 'utf8');
}
