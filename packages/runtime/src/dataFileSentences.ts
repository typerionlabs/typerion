/*
 * What an author reads when a cell can't have one of its notebook's files. A published recording keeps
 * a cell's failure as text, so these words last as long as the records that hold them.
 */

import {MAX_DATA_FILE_BYTES} from '#/schemas/limits.ts';

/*
 * Constants.
 */

/** A store that keeps no files gives this as its refusal. */
export const BROWSER_HOLDS_NO_FILES = 'This browser holds no notebook files yet.';

/** Why a page with no store behind it, such as a published reader's, refuses a file the lock lists. */
export const PUBLISHED_PAGE_READS_NO_FILES = "A published page can't read a notebook's files yet.";

const BYTES_PER_MEGABYTE = 1_000_000;

/** The ceiling in the words a file browser uses, which ui's `formatFileSize` prints the same way. */
const LARGEST_FILE = `${MAX_DATA_FILE_BYTES / BYTES_PER_MEGABYTE} MB`;

/*
 * Helpers.
 */

/** The page's version of the notebook is no longer current, so its lock may no longer hold `path`. */
export function describeMovedFile(path: string): string {
  return `The notebook changed since this page opened it. Reload the page to read \`${path}\`.`;
}

/** @param reason The store's own sentence, said as it is. */
export function describeRefusedFile(path: string, reason: string): string {
  return `\`${path}\` couldn't be read. ${reason}`;
}

export function describeMismatchedFile(path: string): string {
  return `\`${path}\` doesn't match the SHA-256 the lock pins for it, so no cell reads it.`;
}

export function describeUnlistedFile(path: string): string {
  return `This notebook has no file \`${path}\`.`;
}

/** @param written The path as the cell wrote it. @param listed The path as the lock spells it. */
export function describeMiscasedFile(written: string, listed: string): string {
  return `This cell reads \`${written}\`, but the notebook's file is \`${listed}\`. Write the path as \`${listed}\`.`;
}

/**
 * A cell built the path of a listed file as it ran, so its run never loaded the file.
 * @param path The path as the lock spells it.
 */
export function describeUnnamedFile(path: string): string {
  return `This cell builds the path \`${path}\` as it runs, and Typerion loads only the files a cell names. Write \`'${path}'\` in the cell as text.`;
}

/**
 * A package fetched the path itself, which goes to the sandbox's own server and never reaches the
 * notebook's file.
 * @param call The package's function, such as `d3.csv`, or `undefined` when the stack names none.
 */
export function describePackageFetch(path: string, call: string | undefined): string {
  const fetch = `\`await fetch('${path}')\``;
  if (call === undefined) {
    return `A package can't read \`${path}\` itself. Read it with ${fetch} and pass the text to the package.`;
  }
  return `\`${call}\` can't read \`${path}\` itself. Read it with ${fetch} and pass the text to \`${call}\`.`;
}

/** A cell's `fetch` of a notebook's file asked for a method other than `GET` or `HEAD`. */
export function describeReadOnlyFile(path: string): string {
  return `\`${path}\` can only be read, not sent to.`;
}

export function describeLateFile(path: string): string {
  return `\`${path}\` didn't arrive. Run the cell again.`;
}

export function describeLargeFile(path: string): string {
  return `\`${path}\` is larger than ${LARGEST_FILE}, the most a notebook's file can be here. Use a smaller file, or split it.`;
}
