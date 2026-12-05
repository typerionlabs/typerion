import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';

import {rememberCopiedCellSizing} from '#/lib/copiedSizing.ts';
import type {ReaderBuildRecord} from '#/schemas/readerBuild.ts';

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

/** @sideEffect Retains a copy's source-matched drawing reservations before navigation. */
export function rememberNotebookSizing(
  notebook: Notebook,
  record: ReaderBuildRecord,
  sandboxOrigin: string
): void {
  const cells = new Map(notebook.cells.map(cell => [cell.name, cell]));
  for (const [name, result] of record.cells) {
    const cell = cells.get(name);
    if (cell !== undefined && result.sizing !== undefined) {
      rememberCopiedCellSizing(sandboxOrigin, cell, result.sizing);
    }
  }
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
