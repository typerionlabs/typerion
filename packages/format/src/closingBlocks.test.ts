import * as v from 'valibot';
import {describe, expect, it} from 'vite-plus/test';

import {readLock, writeLock} from '#/closingBlocks.ts';
import {readNotebookFile, writeNotebookFile} from '#/index.ts';
import {notebookSchema} from '#/schemas/notebook.ts';
import type {Lock, LockEntry} from '#/types/notebook.ts';

/*
 * Constants.
 */

const LINE = 4;

/*
 * Tests.
 */

describe('writeLock ordering', () => {
  it.each([
    [
      ['Zeta', 'alpha', 'a', 'A', 'Beta'],
      ['A', 'a', 'alpha', 'Beta', 'Zeta']
    ],
    [
      ['rlang', 'R6', 'rb', 'r5'],
      ['r5', 'R6', 'rb', 'rlang']
    ],
    [
      ['b', '9lives', 'a', '10x'],
      ['10x', '9lives', 'a', 'b']
    ],
    [
      ['ab', 'a', 'abc'],
      ['a', 'ab', 'abc']
    ],
    // An astral character sorts by code point, so it follows a later BMP one.
    [
      ['\u{1F600}', '～', 'z'],
      ['z', '～', '\u{1F600}']
    ]
  ])('sorts %j as %j', (names, sorted) => {
    expect(namesOf(names)).toEqual(sorted);
  });

  it('orders the same whatever order the entries arrive in', () => {
    const names = ['Zeta', 'alpha', 'R6', 'r5', '\u{1F600}', 'a'];
    expect(namesOf(names)).toEqual(namesOf(names.toReversed()));
  });
});

describe('writeLock quoting', () => {
  const ODD_NAMES = [
    'a.b',
    'with space',
    'say "hi"',
    String.raw`back\slash`,
    'line\nbreak',
    'tab\there',
    'del\x7fchar',
    'nul\x00char',
    'naïve',
    '\u{1F600}',
    '[table]',
    '',
    'a=b'
  ];

  it.each(ODD_NAMES)('round-trips the package name %j', name => {
    const lock = lockOf({[name]: {version: '1.0.0', sha256: undefined}});
    expect(readLock(writeLock(lock), LINE)).toEqual(lock);
  });

  it('leaves a plain name bare and quotes any other', () => {
    const text = writeLock(lockOf({'plain-name_1': entry('1'), 'a.b': entry('1')}));
    expect(text).toContain('\nplain-name_1 = ');
    expect(text).toContain('"a.b" = ');
  });

  it('round-trips versions with quotes, backslashes and DEL', () => {
    const version = 'v"1"\\\x7f\n';
    const lock = lockOf({pkg: entry(version)});
    expect(readLock(writeLock(lock), LINE)).toEqual(lock);
  });

  it('writes kept values before the first table and kept tables after the lock tables', () => {
    const lock: Lock = {
      packages: {npm: {a: entry('1')}},
      resolved: {},
      kept: {note: 'hi', extra: {x: 1}}
    };
    const text = writeLock(lock);
    expect(text.indexOf('note')).toBeLessThan(text.indexOf('[npm]'));
    expect(text.indexOf('[npm]')).toBeLessThan(text.indexOf('[extra]'));
    expect(readLock(text, LINE)).toEqual(lock);
  });

  it('writes an empty lock as an empty string', () => {
    expect(writeLock({packages: {}, resolved: {}, kept: {}})).toBe('');
  });
});

describe('Python resolved roots', () => {
  it('preserves direct-root provenance separately from transitive entries across file writes', () => {
    const sha256 = 'a'.repeat(64);
    const lock = readLock(
      `[pypi]
direct = {version = "1.0.0", sha256 = "${sha256}"}
[resolved.pypi]
direct = {version = "1.0.0", sha256 = "${sha256}", root = true}
dependency = {version = "2.0.0", sha256 = "${sha256}"}`,
      LINE
    );

    expect(lock.resolved.pypi?.direct).toEqual({version: '1.0.0', sha256, isRoot: true});
    expect(lock.resolved.pypi?.dependency).toEqual({version: '2.0.0', sha256});
    expect(readLock(writeLock(lock), LINE)).toEqual(lock);
  });

  it.each(['false', '"true"', '[]'])('refuses a non-root witness %s rather than discarding it', root => {
    expect(() => readLock(`[resolved.pypi]\ndirect = {version = "1", root = ${root}}`, LINE)).toThrow(
      expect.objectContaining({code: 'invalid-lock-entry'})
    );
  });

  it.each(['pypi', 'npm', 'resolved.cran'])('refuses a root flag in [%s]', table => {
    expect(() => readLock(`[${table}]\ndirect = {version = "1", root = true}`, LINE)).toThrow(
      expect.objectContaining({code: 'invalid-lock-entry'})
    );
  });
});

describe('Python closure digest', () => {
  const wheel = '353eb2f34c09d098b2880eee8bef21832eae6d174f48c5762fff7e5fcb74d01d';
  const digest = 'f94742ec3ba846bc166c4aed940e5ac7cc5add1d95cc9fb4b0a987b10ae7e485';

  it('preserves root digest metadata and ordinary transitive pins across writes', () => {
    const lock = readLock(
      `[resolved.pypi]
humanize = {version = "4.16.0", sha256 = "${wheel}", root = true, closure_sha256 = "${digest}"}
dependency = {version = "2.0.0", sha256 = "${wheel}"}`,
      LINE
    );
    expect(lock.resolved.pypi?.humanize).toEqual({
      version: '4.16.0',
      sha256: wheel,
      isRoot: true,
      closureSha256: digest
    });
    expect(lock.resolved.pypi?.dependency).toEqual({version: '2.0.0', sha256: wheel});
    const written = writeLock(lock);
    expect(written).toContain(`closure_sha256 = "${digest}"`);
    expect(readLock(written, LINE)).toEqual(lock);
  });

  it('preserves the humanize closure digest through notebook file writes', () => {
    const text = [
      '---',
      'typerion: 1',
      '---',
      '',
      '```toml {.lock}',
      '[resolved.pypi]',
      `humanize = {version = "4.16.0", sha256 = "${wheel}", root = true, closure_sha256 = "${digest}"}`,
      '```',
      ''
    ].join('\n');
    const notebook = readNotebookFile(text).notebook;
    if (notebook === undefined) {
      throw new Error('Expected the notebook to read.');
    }
    const written = writeNotebookFile(notebook);
    expect(written).toContain(`closure_sha256 = "${digest}"`);
    expect(readNotebookFile(written).notebook?.lock).toEqual(notebook.lock);
  });

  it('keeps a root without a digest as partial data', () => {
    const lock = readLock('[resolved.pypi]\nhumanize = {version = "4.16.0", root = true}', LINE);
    expect(lock.resolved.pypi?.humanize).toEqual({version: '4.16.0', sha256: undefined, isRoot: true});
    expect(writeLock(lock)).not.toContain('closure_sha256');
    expect(readLock(writeLock(lock), LINE)).toEqual(lock);
  });

  it.each(['"short"', `"${'g'.repeat(64)}"`, '42', 'true'])('rejects a malformed digest %s', value => {
    expect(() =>
      readLock(`[resolved.pypi]\nx = {version = "1", root = true, closure_sha256 = ${value}}`, LINE)
    ).toThrow(expect.objectContaining({code: 'invalid-lock-entry'}));
  });

  it.each(['pypi', 'npm', 'cran', 'resolved.npm', 'resolved.cran'])('rejects a digest in [%s]', table => {
    expect(() => readLock(`[${table}]\nx = {version = "1", closure_sha256 = "${digest}"}`, LINE)).toThrow(
      expect.objectContaining({code: 'invalid-lock-entry'})
    );
  });

  it('rejects a digest on a transitive Python entry', () => {
    expect(() =>
      readLock(`[resolved.pypi]\nx = {version = "1", closure_sha256 = "${digest}"}`, LINE)
    ).toThrow(expect.objectContaining({code: 'invalid-lock-entry'}));
  });

  it('accepts a digest only on a resolved Python root in the strict notebook schema', () => {
    const notebook = readNotebookFile('---\ntyperion: 1\n---\n').notebook;
    expect(notebook).toBeDefined();
    const entry = {version: '4.16.0', sha256: wheel};
    const withLock = (packages: unknown, resolved: unknown) => ({
      ...notebook,
      lock: {packages, resolved, kept: {}}
    });
    expect(
      v.safeParse(
        notebookSchema,
        withLock(
          {},
          {
            pypi: {humanize: {...entry, isRoot: true, closureSha256: digest}}
          }
        )
      ).success
    ).toBe(true);
    expect(
      v.safeParse(
        notebookSchema,
        withLock(
          {},
          {
            pypi: {humanize: {...entry, isRoot: true}}
          }
        )
      ).success
    ).toBe(true);
    for (const [packages, resolved] of [
      [{pypi: {humanize: {...entry, closureSha256: digest}}}, {}],
      [{npm: {humanize: {...entry, closureSha256: digest}}}, {}],
      [{}, {cran: {humanize: {...entry, closureSha256: digest}}}],
      [{}, {pypi: {humanize: {...entry, closureSha256: digest}}}],
      [{}, {pypi: {humanize: {...entry, isRoot: true, closureSha256: 'bad'}}}]
    ]) {
      expect(v.safeParse(notebookSchema, withLock(packages, resolved)).success).toBe(false);
    }
  });
});

describe('readLock failures', () => {
  it('names the path of a bad entry in an ecosystem', () => {
    expect(() => readLock('[npm]\nleft = 1', LINE)).toThrow(
      expect.objectContaining({code: 'invalid-lock-entry', message: expect.stringContaining('`npm.left`')})
    );
  });

  it('names the resolved path of a bad entry under resolved', () => {
    expect(() => readLock('[resolved.pypi]\nx = 1', LINE)).toThrow(
      expect.objectContaining({
        code: 'invalid-lock-entry',
        message: expect.stringContaining('`resolved.pypi.x`')
      })
    );
  });

  it('refuses an ecosystem that is not a table', () => {
    expect(() => readLock('npm = "x"', LINE)).toThrow(expect.objectContaining({code: 'invalid-lock-entry'}));
  });

  it('drops other keys of an entry table', () => {
    expect(readLock('[npm]\nleft = {version = "1", extra = true}', LINE).packages).toEqual({
      npm: {left: {version: '1', sha256: undefined}}
    });
  });

  it('reads a resolved that is no table as resolving nothing, and keeps nothing for it', () => {
    expect(readLock('resolved = "x"', LINE)).toEqual({packages: {}, resolved: {}, kept: {}});
  });

  it('leaves out an ecosystem with no entries', () => {
    expect(readLock('[npm]', LINE).packages).toEqual({});
  });
});

/*
 * Helpers.
 */

function entry(version: string): LockEntry {
  return {version, sha256: undefined};
}

function lockOf(npm: Readonly<Record<string, LockEntry>>): Lock {
  return {packages: {npm}, resolved: {}, kept: {}};
}

function namesOf(names: readonly string[]): readonly string[] {
  const text = writeLock(lockOf(Object.fromEntries(names.map(name => [name, entry('1')]))));
  return Object.keys(readLock(text, LINE).packages.npm ?? {});
}
