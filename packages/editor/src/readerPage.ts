import type {Notebook} from '@typerionlabs/format';

import type {ReaderCell, ReaderPage} from '#/types/reader.ts';

/*
 * Constants.
 */

/**
 * The page form's own version, apart from a stored build's. Raise it only for a deliberate break: a
 * field the page reads removed or retyped, or one added whose absence an older page would render
 * wrongly. An optional field with its meaning when absent stated never raises it.
 */
export const READER_PAGE_VERSION = 1;

/** What a reader reads when a page was made by a newer Typerion than the one it runs. */
export const NEWER_PAGE =
  "This page was made with a newer Typerion than the one running here, so it can't be shown yet. Try again later.";

/** What a reader reads when a page's saved copy, or the form it arrived in, can't be read. */
export const UNREADABLE_PAGE =
  'This page’s saved copy can’t be read, so it can’t be shown. That’s a bug in Typerion.';

/*
 * Helpers.
 */

/** The page form of `notebook`: only what a reader's page reads, with no key left `undefined`. */
export function readReaderPage(notebook: Notebook): ReaderPage {
  const page: ReaderPage = {
    version: READER_PAGE_VERSION,
    title: notebook.title,
    summary: notebook.summary,
    cells: notebook.cells.map(readReaderCell)
  };
  const files = notebook.lock.data;
  return files === undefined ? page : {...page, files};
}

function readReaderCell({name, language, source, read, shell}: Notebook['cells'][number]): ReaderCell {
  const cell: ReaderCell = {name, language, source};
  const withRead = read === undefined ? cell : {...cell, read};
  return shell === undefined ? withRead : {...withRead, shell};
}
