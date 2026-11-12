import {ERROR_CODES} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {describeUnreadNotebook} from '#/notebookImportFailures.ts';

/*
 * Constants.
 */

const IMPORTER = 'typerion:milo/stars';
const UNREAD = 'typerion:milo/peaks';

/** The codes an importer hears about as the lock, or as a newer Typerion. Every other code is the file. */
const LOCK_CODES: ReadonlySet<string> = new Set(['lock-not-toml', 'invalid-lock-entry']);
const NEWER_CODE = 'newer-version';

/*
 * Tests.
 */

describe('describeUnreadNotebook', () => {
  it.each(ERROR_CODES)('words the refused code %s in one clause, read directly or in turn', code => {
    const unread = {kind: 'unreadable', notebook: UNREAD, code} as const;
    const direct = describeUnreadNotebook(unread, undefined);
    const nested = describeUnreadNotebook(unread, IMPORTER);

    expect(direct.startsWith(`\`${UNREAD}\``)).toBe(true);
    expect(nested.startsWith(`\`${IMPORTER}\` imports \`${UNREAD}\``)).toBe(true);
    for (const text of [direct, nested]) {
      expect(text.includes('newer Typerion')).toBe(code === NEWER_CODE);
      expect(text.includes("lock isn't one Typerion can read")).toBe(LOCK_CODES.has(code));
      expect(text.includes("isn't a notebook Typerion can read")).toBe(
        code !== NEWER_CODE && !LOCK_CODES.has(code)
      );
    }
  });

  it('sends a newer notebook to an update, not to its author', () => {
    const unread = {kind: 'unreadable', notebook: UNREAD, code: 'newer-version'} as const;

    expect(describeUnreadNotebook(unread, undefined)).toBe(
      `\`${UNREAD}\` was saved by a newer Typerion than this one, so it can't be read here until this one is updated.`
    );
    expect(describeUnreadNotebook(unread, IMPORTER)).not.toContain('author');
  });
});
