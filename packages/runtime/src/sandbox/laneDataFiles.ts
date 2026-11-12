/*
 * A lane Worker's copy of the notebook's files, kept in the folder a cell runs in under their lock
 * paths, so a cell's `open('data/stars.csv')` reads the bytes the lock pins. Its `data/` folder holds
 * those files and only those. Each file and each folder in it is read-only, so a cell can't add to,
 * change, remove or rename what the next cell reads.
 */

import {describeUnopenedFile} from '#/sandbox/dataFiles.ts';
import {writeFileChunks} from '#/sandbox/readerFiles.ts';
import type {ReaderFileSystem} from '#/sandbox/readerFiles.ts';
import type {LaneNotebookFiles, LaneReply} from '#/sandbox/workerLane.ts';

/*
 * Types.
 */

export type LaneDataFileSystem = ReaderFileSystem & {
  /** Makes the folder, and each folder above it that's missing. */
  readonly makeFolder: (path: string) => void | Promise<void>;
  /** Sets the mode of each folder that exists, and skips one that doesn't. */
  readonly setFolderMode: (paths: readonly string[], mode: number) => void | Promise<void>;
};

/*
 * Constants.
 */

const SEPARATOR = '/';

/** The folder below a cell's working directory that holds its notebook's files. */
const DATA_FOLDER = 'data';

/** A folder the Worker writes into while it syncs. */
const OPEN_FOLDER_MODE = 0o755;

/** A folder a cell can list and read, but not add to, remove from or rename in. */
const SHUT_FOLDER_MODE = 0o555;

/**
 * @param describeFailure The language's words for an error it can't recover from.
 * @param postReply Posts a reply to the lane, which counts a run's files as written once told.
 * @sideEffect Keeps the SHA-256 of each file it wrote, by folder and path.
 */
export function createLaneDataFiles(
  fs: LaneDataFileSystem,
  describeFailure: (error: unknown) => string,
  postReply: (reply: LaneReply) => void
) {
  const writtenByFolder = new Map<string, Map<string, string>>();
  const write = async ({folder, listed, named}: LaneNotebookFiles): Promise<void> => {
    const written = writtenByFolder.get(folder) ?? new Map<string, string>();
    writtenByFolder.set(folder, written);
    const sentPaths = new Set(named.map(file => file.path));
    const stale = [...written]
      .filter(([path, sha256]) => listed[path] !== sha256 || sentPaths.has(path))
      .map(([path]) => path);
    const dataFolder = joinPath(folder, DATA_FOLDER);
    const touched = [...stale, ...named.map(file => file.path)];
    const folders = [dataFolder, ...new Set(touched.flatMap(path => listInnerFolders(folder, path)))];
    await fs.setFolderMode(folders, OPEN_FOLDER_MODE);
    try {
      if (stale.length > 0) {
        await fs.remove(stale.map(path => joinPath(folder, path)));
        for (const path of stale) {
          written.delete(path);
        }
      }
      await fs.makeFolder(dataFolder);
      for (const file of named) {
        const target = joinPath(folder, file.path);
        await fs.makeFolder(target.slice(0, target.lastIndexOf(SEPARATOR)));
        await writeFileChunks(fs, target, new Blob([file.bytes]));
        await fs.protect([target]);
        written.set(file.path, listed[file.path]);
      }
    } finally {
      await fs.setFolderMode(folders, SHUT_FOLDER_MODE);
    }
  };
  return {
    /**
     * Brings `folder` to the lock: removes each file it wrote that the lock no longer pins as written,
     * then writes each sent file, read-only. A file a cell wrote itself stays.
     * @sideEffect Writes and removes files in the Worker's file system, and tells the lane run `id`'s
     * files are written.
     * @returns The reply that ends the Worker when a file can't be written, since the lane would count
     * it as holding every file it was sent, or `undefined` once each is written.
     */
    sync: async (
      id: number,
      files: LaneNotebookFiles
    ): Promise<Extract<LaneReply, {readonly type: 'fatal'}> | undefined> => {
      try {
        await write(files);
        postReply({type: 'synced', id});
        return undefined;
      } catch (error) {
        return {type: 'fatal', error: describeFailure(error)};
      }
    }
  };
}

/*
 * Helpers.
 */

/**
 * A cell's error, or the sentence for a notebook's file it failed to open when it has one.
 * @param unopened The path the language failed to open, as the cell's code gave it.
 */
export function describeLaneFailure(
  error: string,
  unopened: string | undefined,
  files: LaneNotebookFiles
): string {
  if (unopened === undefined) {
    return error;
  }
  return describeUnopenedFile(unopened, Object.keys(files.listed)) ?? error;
}

/** Each folder inside `data/` that holds `path`, outermost first, such as `data/raw` for `data/raw/x.csv`. */
function listInnerFolders(folder: string, path: string): readonly string[] {
  const parts = path.split(SEPARATOR).slice(1, -1);
  return parts.map((_, index) =>
    joinPath(folder, [DATA_FOLDER, ...parts.slice(0, index + 1)].join(SEPARATOR))
  );
}

function joinPath(folder: string, path: string): string {
  return `${folder}${SEPARATOR}${path}`;
}
