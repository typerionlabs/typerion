import {describe, expect, it} from 'vite-plus/test';

import {readLock, writeLock} from '#/closingBlocks.ts';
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
