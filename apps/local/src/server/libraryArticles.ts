/*
 * The app's library articles, each read from the build the library keeps for it.
 */

import {readReaderBuild} from '@typerionlabs/editor/schemas';
import type {ReaderBuildReading} from '@typerionlabs/editor/schemas';
import {readNotebookFile} from '@typerionlabs/format';
import {computeRecordedFrameCssHash, computeRecordedSourceHash} from '@typerionlabs/format/recording';
import {createLibraryArticles} from '@typerionlabs/library';
import {readLibraryBuild} from '@typerionlabs/library/builds';
import {readFramePagesText} from '@typerionlabs/runtime/pages';

/*
 * Constants.
 */

/** The name a record's source hash files a build's captured imports under. */
const BUILD_IMPORTS = 'typerion:build-imports';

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
  const reading = readReaderBuild(build.stored, build.text);
  const notebook = readNotebookFile(build.text).notebook;
  if (reading.kind !== 'read' || notebook === undefined) {
    return reading;
  }
  // The build's captured imports stand for the notebooks it imports: they change when any of them does.
  const imports = new Map([[BUILD_IMPORTS, JSON.stringify(reading.source.program.imports ?? null)]]);
  const [notebookHash, frameCssHash] = await Promise.all([
    computeRecordedSourceHash(notebook, imports),
    computeRecordedFrameCssHash(readFramePagesText())
  ]);
  return {...reading, recording: {notebookHash, frameCssHash}};
}
