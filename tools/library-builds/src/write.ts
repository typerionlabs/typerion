/*
 * Writes each library notebook's reader build into the library, so an app shows an example without
 * compiling it. Run it by hand, with the network, whenever a library notebook, its lock or the build's
 * shape changes: the compiler fetches npm packages' declarations from esm.sh, so a build isn't written
 * offline, and the library keeps the builds it writes.
 */

import {mkdirSync, writeFileSync} from 'node:fs';

import {buildNotebook} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {checkStopsPublish} from '@typerionlabs/compiler/run-problems';
import {prepareNotebookReader} from '@typerionlabs/editor/reader/prepare';
import {writeReaderBuild} from '@typerionlabs/editor/schemas';
import {readNotebookFile} from '@typerionlabs/format';
import type {LockTables} from '@typerionlabs/format';
import {createLibraryResolver, LIBRARY_NODES, readLibraryNotebook} from '@typerionlabs/library';

/*
 * Constants.
 */

const BUILDS = new URL('../../../packages/library/src/builds/', import.meta.url);

/*
 * Script.
 */

mkdirSync(BUILDS, {recursive: true});
const tools = await loadCompileTools();
for (const node of LIBRARY_NODES) {
  if (node.kind !== 'notebook') {
    continue;
  }
  const label = `${node.workspace}/${node.name}`;
  const snapshot = await readLibraryNotebook(node.workspace, node.name);
  const notebook = snapshot === undefined ? undefined : readNotebookFile(snapshot.source).notebook;
  if (snapshot === undefined || notebook === undefined) {
    throw new Error(`The library notebook ${label} isn't a notebook file.`);
  }
  const build = await buildNotebook(tools, notebook, createLibraryResolver());
  if (build.built === undefined || build.problems.some(checkStopsPublish)) {
    const problems = build.problems.map(problem => problem.message).join(' ');
    throw new Error(`The library notebook ${label} doesn't build: ${problems}`);
  }
  const unpinned = listUnpinned(build.lockAdditions);
  if (unpinned.length > 0) {
    // A build that resolves a package its lock doesn't pin changes by itself on the next write.
    throw new Error(`The library notebook ${label} doesn't pin ${unpinned.join(', ')}. Pin it in its lock.`);
  }
  const source = await prepareNotebookReader({notebook, build});
  writeFileSync(
    new URL(`${node.name}.build.json`, BUILDS),
    `${JSON.stringify(writeReaderBuild(source, snapshot.source))}\n`
  );
  console.log(`Wrote ${label}'s build.`);
}

/*
 * Helpers.
 */

/** Each package a build resolved that its lock doesn't pin, as `ecosystem:name version`. */
function listUnpinned(additions: LockTables): readonly string[] {
  return Object.entries(additions).flatMap(([ecosystem, entries]) =>
    Object.entries(entries ?? {}).map(([name, entry]) => `${ecosystem}:${name} ${entry.version}`)
  );
}
