import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';

import {keepCarriedResults} from '#/lib/carriedResults.ts';
import type {CarriedRecord} from '#/lib/carriedResults.ts';
import {rememberCopiedCellSizing} from '#/lib/copiedSizing.ts';
import type {ReadRecordedFigure} from '#/recordedFigures.ts';

/*
 * Types.
 */

/** The record of what a copy was made from, with where its figure files and saved pictures are read. */
export type CopiedRecord = {
  readonly record: CarriedRecord;
  readonly readFigure: ReadRecordedFigure | undefined;
  readonly pictureURL: ((hash: string) => string | undefined) | undefined;
};

/*
 * Constants.
 */

/** What a copy's title starts with, so the copy and the notebook it came from read apart. */
const COPY_PREFIX = 'Copy of ';

/*
 * Helpers.
 */

/**
 * A notebook file's text as a copy of it: the same notebook, titled as a copy.
 * @throws When the text isn't a notebook, naming its first problem.
 */
export function computeNotebookCopy(text: string): Notebook {
  const read = readNotebookFile(text);
  if (read.notebook === undefined) {
    throw new Error(`The notebook couldn't be read: ${read.problems[0]?.message ?? 'it has no notebook.'}`);
  }
  return {...read.notebook, title: computeCopyTitle(read.notebook.title)};
}

/**
 * Keeps what a copy brings from its source's record: each drawing's reserved size at `sandboxOrigin`, and
 * each cell's recorded result with the files it names.
 * @sideEffect Writes `localStorage` and IndexedDB, and fetches the record's files.
 */
export async function keepCopiedRecord(
  copy: CopiedRecord & {
    readonly notebookId: string;
    readonly notebook: Notebook;
    readonly sandboxOrigin: string;
  }
): Promise<void> {
  const cells = new Map(copy.notebook.cells.map(cell => [cell.name, cell]));
  for (const [name, result] of copy.record.cells) {
    const cell = cells.get(name);
    if (cell !== undefined && result.sizing !== undefined) {
      rememberCopiedCellSizing(copy.sandboxOrigin, cell, result.sizing);
    }
  }
  await keepCopiedResults(copy);
}

/**
 * Keeps each cell's recorded result from the record a copy was made with, with the files it names, which
 * show, in their recorded sizes, until the copy's own runs replace them.
 * @sideEffect Writes IndexedDB and `localStorage`, and fetches the record's files.
 */
export async function keepCopiedResults(
  copy: CopiedRecord & {readonly notebookId: string; readonly notebook: Notebook}
): Promise<void> {
  await keepCarriedResults({...copy, cells: copy.notebook.cells});
}

/**
 * The title of a copy. A copy of a copy keeps its title, as a document editor's does, so copies never
 * stack. An untitled notebook stays untitled, so its copy shows the same empty title field.
 */
function computeCopyTitle(title: string): string {
  if (title === '' || title.startsWith(COPY_PREFIX)) {
    return title;
  }
  return `${COPY_PREFIX}${title}`;
}
