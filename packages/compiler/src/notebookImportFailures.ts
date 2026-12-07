import type {ErrorCode} from '@typerionlabs/format';

import type {NotebookImportFailure, UnreadNotebook} from '#/types/notebookImports.ts';

/*
 * Types.
 */

/** What an importer can say about a file format refused: its lock, a newer Typerion, or anything else. */
type Refusal = 'lock' | 'newer-version' | 'unreadable';

/*
 * Constants.
 */

/**
 * Every code format's reader refuses a file with, by what an importer can say of it. A published file
 * was read when it was published, so a refusal now is a damaged copy or a reader of another version, and
 * the owner's own sentence, which tells its author how to fix it, never reaches an importer.
 */
const REFUSALS_BY_CODE: Readonly<Record<ErrorCode, Refusal>> = {
  'nul-byte': 'unreadable',
  'missing-front-matter': 'unreadable',
  'front-matter-not-yaml': 'unreadable',
  'front-matter-not-mapping': 'unreadable',
  'missing-version': 'unreadable',
  'newer-version': 'newer-version',
  'invalid-front-matter-field': 'unreadable',
  'reserved-front-matter-key': 'unreadable',
  'unknown-preview-cell': 'unreadable',
  'invalid-cell-name': 'unreadable',
  'duplicate-cell-name': 'unreadable',
  'unknown-cell-language': 'unreadable',
  'unclosed-fence': 'unreadable',
  'invalid-read-part': 'unreadable',
  'csv-unclosed-quote': 'unreadable',
  'csv-row-length': 'unreadable',
  'invalid-column-name': 'unreadable',
  'invalid-column-type': 'unreadable',
  'invalid-result-column': 'unreadable',
  'invalid-shared-name': 'unreadable',
  'companion-without-cell': 'unreadable',
  'lock-not-toml': 'lock',
  'invalid-lock-entry': 'lock'
};

/**
 * What follows any unverified copy, however it went wrong, since the host's fault is one its author can
 * do nothing about.
 */
const UNVERIFIED_SENTENCE =
  'isn’t the copy that was published, so Typerion didn’t use it. The site serving it is at fault, not your notebook. Try again later.';

/*
 * Helpers.
 */

/** A failure that keeps `unread`, so each importer up the chain can word it again for itself. */
export function failUnread(
  code: NotebookImportFailure['code'],
  unread: UnreadNotebook,
  importer: string | undefined
): NotebookImportFailure {
  return {code, message: describeUnreadNotebook(unread, importer), unread};
}

/**
 * What an importer reads when `unread` couldn't be read: the notebook first, what's wrong with it, what
 * it stops, and whose fix it is. `importer` is the notebook the reader imports directly when `unread`
 * is one it imports in turn, which pins it by hash, so only `importer`'s author can fix that.
 */
export function describeUnreadNotebook(unread: UnreadNotebook, importer: string | undefined): string {
  const x = `\`${unread.notebook}\``;
  if (importer === undefined) {
    return describeDirectRefusal(x, unread);
  }
  const a = `\`${importer}\``;
  if (unread.kind === 'unverified') {
    return `${a} imports ${x}, and what arrived for ${x} ${UNVERIFIED_SENTENCE}`;
  }
  if (unread.kind === 'unpinned') {
    return `${a} imports ${x} without pinning it, so ${a} can't be read here. ${a}'s author needs to pin it and publish again.`;
  }
  const refusal = REFUSALS_BY_CODE[unread.code];
  if (refusal === 'newer-version') {
    return `${a} imports ${x}, which was saved by a newer Typerion than this one, so ${a} can't be read here until this one is updated.`;
  }
  const wrong =
    refusal === 'lock' ? "its lock isn't one Typerion can read" : "it isn't a notebook Typerion can read";
  return `${a} imports ${x}, and ${wrong}, so ${a} can't be read here. ${a}'s author needs to publish it again with a ${x} that reads. Import ${a} again once they have.`;
}

function describeDirectRefusal(x: string, unread: UnreadNotebook): string {
  if (unread.kind === 'unverified') {
    return `What arrived for ${x} ${UNVERIFIED_SENTENCE}`;
  }
  if (unread.kind === 'unpinned') {
    throw new Error(`${unread.notebook} can be unpinned only as an import of another notebook.`);
  }
  const refusal = REFUSALS_BY_CODE[unread.code];
  if (refusal === 'newer-version') {
    return `${x} was saved by a newer Typerion than this one, so it can't be read here until this one is updated.`;
  }
  if (refusal === 'lock') {
    return `${x}: its lock isn't one Typerion can read, so it can't be read here. Its author needs to fix its lock. Import it again once they have.`;
  }
  return `${x} isn't a notebook Typerion can read. Its author needs to fix it. Import it again once they have.`;
}
