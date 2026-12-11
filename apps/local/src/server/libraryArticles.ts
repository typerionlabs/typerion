/*
 * The app's library articles, each read from the build and the record the library keeps for it.
 */

import {createRequire} from 'node:module';
import {isAbsolute} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

import {computeRecordingCells} from '@typerionlabs/editor/recording';
import {computeReaderBuildRecording, readReaderBuild} from '@typerionlabs/editor/schemas';
import type {ReaderBuildReading, ReaderBuildRecord} from '@typerionlabs/editor/schemas';
import {createLibraryArticles} from '@typerionlabs/library';
import {readLibraryBuild} from '@typerionlabs/library/builds';
import {readLibraryRecord} from '@typerionlabs/library/records';
import {readFramePagesText} from '@typerionlabs/runtime/pages';
import {readRecordedView} from '@typerionlabs/runtime/recording';
import type {RecordedViewIdentity} from '@typerionlabs/runtime/recording';
import * as v from 'valibot';

/*
 * Constants.
 */

const SANDBOX_DIR_VARIABLE = 'TYPERION_SANDBOX_DIR';

/*
 * Schemas.
 */

const sandboxDirSchema = v.optional(
  v.pipe(v.string(), v.check(isAbsolute, 'It must be an absolute path to the built sandbox pages.'))
);

/*
 * Config.
 */

/**
 * Where the runtime's build writes its sandbox pages. A server that ships them beside its bundle names
 * them in `TYPERION_SANDBOX_DIR`. Otherwise they are found through the package rather than its `pages`
 * module's own address, which moves once the server is bundled.
 */
const SANDBOX_DIR = readSandboxDir();

export const libraryArticles = createLibraryArticles({prepare: readBuiltArticle});

/*
 * Helpers.
 */

/** @throws When `TYPERION_SANDBOX_DIR` is set to anything but an absolute path, naming it. */
function readSandboxDir(): string {
  const parsed = v.safeParse(sandboxDirSchema, process.env[SANDBOX_DIR_VARIABLE]);
  if (!parsed.success) {
    throw new Error(`${SANDBOX_DIR_VARIABLE} can't be used: ${parsed.issues[0].message}`);
  }
  return (
    parsed.output ??
    fileURLToPath(
      new URL(
        '../dist/sandbox/',
        pathToFileURL(createRequire(import.meta.url).resolve('@typerionlabs/runtime/pages'))
      )
    )
  );
}

/**
 * The build the library keeps for `<workspace>/<name>`, as core reads it against the notebook's text,
 * with its record when the library keeps one of this page's source.
 * @throws When the library holds no build for it, which its test stops before it ships.
 */
async function readBuiltArticle(workspace: string, name: string): Promise<ReaderBuildReading> {
  const build = await readLibraryBuild(workspace, name);
  if (build === undefined) {
    throw new Error(`The library holds no build for ${workspace}/${name}.`);
  }
  const reading = readReaderBuild(build.stored, build.text);
  if (reading.kind !== 'read') {
    return reading;
  }
  const recording = await computeReaderBuildRecording(
    reading.source,
    build.text,
    readFramePagesText(SANDBOX_DIR)
  );
  const record = await readArticleRecord(workspace, name, {
    ...recording,
    ...computeRecordingCells(reading.source)
  });
  return {...reading, recording, record};
}

/**
 * The record the library keeps for `<workspace>/<name>`, when it is of this page's source. One measured
 * with other frames still serves, its heights the nearest the library has. Its figures are left by hash,
 * with the data each shows under it, so the page loads each drawing apart. A stale one is left out, so
 * the article runs as it would with none, and the library's test stops it before it ships.
 * @sideEffect Loads the record and its figures, and warns of one it can't use.
 */
async function readArticleRecord(
  workspace: string,
  name: string,
  identity: RecordedViewIdentity
): Promise<ReaderBuildRecord | undefined> {
  const stored = await readLibraryRecord(workspace, name);
  if (stored === undefined) {
    return undefined;
  }
  try {
    const {snapshot} = await readRecordedView(stored.stored, identity, stored.readFigure, 'by-hash');
    return {...snapshot, cells: [...snapshot.cells]};
  } catch (error) {
    console.warn(
      `The library's record of ${workspace}/${name} doesn't fit its page, so it runs unrecorded.`,
      error
    );
    return undefined;
  }
}
