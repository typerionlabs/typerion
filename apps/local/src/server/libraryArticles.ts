/*
 * The app's library articles, each read from the build the library keeps for it.
 */

import {readReaderBuild} from '@typerionlabs/editor/schemas';
import type {ReaderBuildReading} from '@typerionlabs/editor/schemas';
import {createLibraryArticles} from '@typerionlabs/library';
import {readLibraryBuild} from '@typerionlabs/library/builds';

/*
 * Constants.
 */

export const libraryArticles = createLibraryArticles({prepare: readBuiltArticle});

/*
 * Helpers.
 */

/**
 * The build the library keeps for `<workspace>/<name>`, as core reads it against the notebook's text.
 * @throws When the library holds no build for it, which its test stops before it ships.
 */
async function readBuiltArticle(workspace: string, name: string): Promise<ReaderBuildReading> {
  const build = await readLibraryBuild(workspace, name);
  if (build === undefined) {
    throw new Error(`The library holds no build for ${workspace}/${name}.`);
  }
  return readReaderBuild(build.stored, build.text);
}
