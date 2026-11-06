import {readFileSync} from 'node:fs';

import {expect, test} from 'vitest';

/*
 * Constants.
 */

const REPO_ROOT = new URL('../../../', import.meta.url);

// A table row whose first cell is a backticked script name, such as "| `check` | Formats… |".
const SCRIPT_ROW = /^\|\s*`([^`]+)`\s*\|/;

/*
 * Tests.
 */

test("README's scripts table lists exactly the scripts in package.json", () => {
  const {scripts} = JSON.parse(readRepoFile('package.json')) as {scripts: Record<string, string>};

  expect(readReadmeScripts()).toEqual(Object.keys(scripts).toSorted());
});

/*
 * Helpers.
 */

function readRepoFile(path: string): string {
  return readFileSync(new URL(path, REPO_ROOT), 'utf8');
}

function readReadmeScripts(): readonly string[] {
  const [, scriptsSection] = readRepoFile('README.md').split(/^## Scripts$/m);
  if (scriptsSection === undefined) {
    throw new Error('README.md has no "## Scripts" section.');
  }
  const [table = ''] = scriptsSection.split(/^## /m);
  return table
    .split('\n')
    .flatMap(line => SCRIPT_ROW.exec(line)?.[1] ?? [])
    .toSorted();
}
