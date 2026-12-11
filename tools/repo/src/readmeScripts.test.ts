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

test.each([
  {manifest: 'package.json', document: 'docs/scripts.md', heading: 'Scripts'},
  {manifest: 'packages/editor/package.json', document: 'docs/scripts.md', heading: 'Editor workspace'},
  {manifest: 'packages/editor/package.json', document: 'packages/editor/README.md', heading: 'Scripts'},
  {manifest: 'packages/typerion/package.json', document: 'docs/scripts.md', heading: 'Typerion package'}
])('$document ($heading) lists exactly the scripts in $manifest', ({manifest, document, heading}) => {
  const {scripts} = JSON.parse(readRepoFile(manifest)) as {scripts: Record<string, string>};
  expect(readDocumentedScripts(document, heading)).toEqual(Object.keys(scripts).toSorted());
});

/*
 * Helpers.
 */

function readRepoFile(path: string): string {
  return readFileSync(new URL(path, REPO_ROOT), 'utf8');
}

function readDocumentedScripts(document: string, heading: string): readonly string[] {
  const [, scriptsSection] = readRepoFile(document).split(`## ${heading}\n`);
  if (scriptsSection === undefined) {
    throw new Error(`${document} has no "${heading}" section.`);
  }
  const [table = ''] = scriptsSection.split(/^## /m);
  return table
    .split('\n')
    .flatMap(line => SCRIPT_ROW.exec(line)?.[1] ?? [])
    .toSorted();
}
