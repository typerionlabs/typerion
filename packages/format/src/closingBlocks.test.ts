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

const HASH = 'a'.repeat(64);

const OTHER_HASH = 'b'.repeat(64);

/** 214 characters, with folders in the middle that the sentence leaves out. */
const LONG_PATH = `data/${'tables/'.repeat(27)}q1/readings-2024.csv`;

/** Each lock table's ruled sentences, word for word. */
const LOCK_SENTENCES: readonly (readonly [source: string, sentence: string])[] = [
  [
    'imports = "x"',
    'The lock\'s `imports` is a table of notebooks and their SHA-256s, such as `"typerion:milo/stars" = "<64 hex digits>"`.'
  ],
  [
    `[imports]\n"typerion:Milo/x" = "${HASH}"`,
    "The lock's import `typerion:Milo/x` isn't a notebook's address. Write it in lowercase letters, digits and dashes, such as `typerion:milo/stars`."
  ],
  [
    '[imports]\n"typerion:milo/x" = 3',
    "The lock's import `typerion:milo/x` needs its SHA-256 as 64 lowercase hex digits."
  ],
  ['npm = "x"', 'The lock\'s `npm` is a table of packages and their versions, such as `axios = "1.20.0"`.'],
  [
    '[resolved]\npypi = 3',
    'The lock\'s `resolved.pypi` is a table of packages and their versions, such as `plotly = "6.0.0"`.'
  ],
  ['cran = 1', 'The lock\'s `cran` is a table of packages and their versions, such as `glue = "1.8.0"`.'],
  [
    '[npm]\naxios = 3',
    'The lock\'s npm package `axios` needs its version in quotes, such as `axios = "1.20.0"`.'
  ],
  [
    '[cran]\n"data.table" = []',
    'The lock\'s CRAN package `data.table` needs its version in quotes, such as `"data.table" = "1.8.0"`.'
  ],
  [
    '[pypi]\nplotly = { version = "1", sha256 = "XYZ" }',
    "The lock's PyPI package `plotly` needs its `sha256` as 64 lowercase hex digits."
  ],
  [
    '[resolved.pypi]\nx = { version = "1", root = false }',
    "The lock's resolved PyPI package `x` has a `root` other than `true`. Write `root = true`, or leave `root` out."
  ],
  [
    '[resolved.pypi]\nx = { version = "1", root = true, closure_sha256 = "XYZ" }',
    "The lock's resolved PyPI package `x` needs its `closure_sha256` as 64 lowercase hex digits."
  ],
  [
    `[resolved.pypi]\nx = { version = "1", closure_sha256 = "${HASH}" }`,
    "The lock's resolved PyPI package `x` has a `closure_sha256` but no `root = true`. Add `root = true`, or leave the digest out."
  ],
  ['[npm]\n"__proto__" = "1"', "The lock's `npm` names a package `__proto__`, which a lock can't hold."]
];

/** A schema library's own words, which never reach an author. */
const SCHEMA_LIBRARY_WORDS = /Invalid|Expected|received|\/\^|×|→/;

/** A malformed value for every field the lock reads. */
const MALFORMED_LOCKS: readonly string[] = [
  ...LOCK_SENTENCES.map(([source]) => source),
  'imports = []',
  'imports = 1979-05-27',
  '[imports]\n"typerion:milo/x" = "XYZ"',
  '[imports]\n"typerion:milo/x" = {a = 1}',
  '[imports]\nx = "y"',
  'resolved = {npm = "x"}',
  '[npm]\naxios = 1979-05-27',
  '[npm]\naxios = {sha256 = "x"}',
  '[npm]\naxios = {version = 1}',
  '[pypi]\nplotly = {version = "1", sha256 = 3}',
  '[resolved.pypi]\nx = {version = "1", root = "yes"}',
  '[resolved.pypi]\nx = {version = "1", root = true, closure_sha256 = 3}',
  'data = []',
  '[data]\n"data/x.csv" = 3',
  '[data]\nx = "y"'
];

/** Each way a `[data]` table fails, with its sentence word for word. */
const DATA_SENTENCES: readonly (readonly [source: string, sentence: string])[] = [
  [
    'data = "x"',
    'The lock\'s `data` is a table of file paths and their SHA-256s, such as `"data/stars.csv" = "<64 hex digits>"`.'
  ],
  [
    `[data]\n"stars.csv" = "${HASH}"`,
    "`stars.csv` isn't in the notebook's `data/` folder. Name it from there, such as `data/stars.csv`."
  ],
  [
    `[data]\n"data/../secret.csv" = "${HASH}"`,
    '`data/../secret.csv` has an empty, `.` or `..` part. Name each folder and then the file, such as `data/tables/stars.csv`.'
  ],
  [
    `[data]\n"data/My Data.csv" = "${HASH}"`,
    "`data/My Data.csv` has a character a path here can't use. Use unaccented letters, digits, `.`, `_` and `-`, such as `data/My-Data.csv`."
  ],
  [
    `[data]\n"data/.env" = "${HASH}"`,
    '`data/.env` starts a part with a dot, which hides it in a downloaded folder. Drop the dot, such as `data/env`.'
  ],
  [
    `[data]\n"data/stars." = "${HASH}"`,
    '`data/stars.` ends a part with a dot, which Windows removes. Leave the dot off, such as `data/stars`.'
  ],
  [
    `[data]\n"data/con.csv" = "${HASH}"`,
    '`data/con.csv` is named `con`, which Windows keeps for a device. Rename it.'
  ],
  [
    `[data]\n"${LONG_PATH}" = "${HASH}"`,
    "`data/…/readings-2024.csv` is 214 characters, and a downloaded folder can't unpack more than 200 on Windows. Use a shorter path."
  ],
  [
    `[data]\n"data/stars.csv" = "${HASH.toUpperCase()}"`,
    '`data/stars.csv` needs its SHA-256 as 64 lowercase hex digits.'
  ],
  [
    `[data]\n"data/A.csv" = "${HASH}"\n"data/a.csv" = "${HASH}"`,
    '`data/A.csv` and `data/a.csv` differ only in case, so a downloaded folder can hold only one. Rename one of them.'
  ],
  [
    `[data]\n"data/A/x.csv" = "${HASH}"\n"data/a/y.csv" = "${HASH}"`,
    '`data/A/x.csv` and `data/a/y.csv` spell one folder two ways, so a downloaded folder can hold only one spelling. Spell it the same in both.'
  ],
  [
    `[data]\n"data/a" = "${HASH}"\n"data/a/b.csv" = "${HASH}"`,
    '`data/a` is a file, and `data/a/b.csv` needs a folder by that name, so a downloaded folder can hold only one. Rename one of them.'
  ]
];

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

describe('LuaRocks file locks', () => {
  it('retains providers, per-file hashes and root provenance through notebook writes', () => {
    const hash = 'a'.repeat(64);
    const lock = readLock(
      `[luarocks]
json = "1.0-1"
[resolved.luarocks]
json = {version = "1.0-1", sha256 = "${hash}", root = true, closure_sha256 = "${hash}", lua = {modules = {json = "src/json.lua"}, files = {"src/json.lua" = "${hash}", LICENSE = "${hash}"}}}`,
      LINE
    );
    const notebook = readNotebookFile('---\ntyperion: 1\n---\n').notebook!;
    const saved = readNotebookFile(writeNotebookFile({...notebook, lock})).notebook!;
    expect(saved.lock.resolved.luarocks?.json).toEqual({
      version: '1.0-1',
      sha256: hash,
      isRoot: true,
      closureSha256: hash,
      lua: {modules: {json: 'src/json.lua'}, files: {'src/json.lua': hash, LICENSE: hash}}
    });
    expect(saved.lock.packages.luarocks?.json).toEqual({version: '1.0-1', sha256: undefined});
  });

  it('rejects malformed file digests and Lua providers in another ecosystem', () => {
    const lua = '{modules = {json = "json.lua"}, files = {"json.lua" = "short"}}';
    expect(() => readLock(`[resolved.luarocks]\njson = {version = "1", lua = ${lua}}`, LINE)).toThrow(
      expect.objectContaining({code: 'invalid-lock-entry'})
    );
    expect(() => readLock(`[npm]\njson = {version = "1", lua = {modules = {}, files = {}}}`, LINE)).toThrow(
      expect.objectContaining({code: 'invalid-lock-entry'})
    );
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

describe('the data table', () => {
  it('reads paths to hashes and is no kept table', () => {
    expect(readLock(`[data]\n"data/stars.csv" = "${HASH}"`, LINE)).toEqual({
      packages: {},
      resolved: {},
      data: {'data/stars.csv': HASH},
      kept: {}
    });
  });

  it('leaves out an empty table, so no table means no files', () => {
    expect(readLock('[data]', LINE)).toEqual({packages: {}, resolved: {}, kept: {}});
    expect(writeLock({packages: {}, resolved: {}, data: {}, kept: {}})).toBe('');
  });

  it('writes after imports and before the packages, in code point order', () => {
    const lock: Lock = {
      ...lockOf({axios: entry('1')}),
      imports: {'typerion:milo/stars': HASH},
      data: {'data/b.csv': HASH, 'data/B.csv': OTHER_HASH, 'data/a/z.csv': HASH}
    };
    expect(writeLock(lock)).toBe(
      [
        '[imports]',
        `"typerion:milo/stars" = "${HASH}"`,
        '',
        '[data]',
        `"data/B.csv" = "${OTHER_HASH}"`,
        `"data/a/z.csv" = "${HASH}"`,
        `"data/b.csv" = "${HASH}"`,
        '',
        '[npm]',
        'axios = "1"'
      ].join('\n')
    );
  });

  it('pins one sentence for each of the twelve ways a data table fails', () => {
    expect(DATA_SENTENCES).toHaveLength(12);
    expect(new Set(DATA_SENTENCES.map(([, sentence]) => sentence)).size).toBe(12);
  });

  it.each(DATA_SENTENCES)('refuses %j, saying so', (source, message) => {
    expect(() => readLock(source, LINE)).toThrow(
      expect.objectContaining({code: 'invalid-lock-entry', line: LINE, message})
    );
  });

  it('asks for a hash in words when the value is no text', () => {
    expect(() => readLock('[data]\n"data/stars.csv" = 3', LINE)).toThrow(
      expect.objectContaining({message: '`data/stars.csv` needs its SHA-256 as 64 lowercase hex digits.'})
    );
  });

  it('keeps the table byte for byte through a notebook round trip', () => {
    const text = [
      '---',
      'typerion: 1',
      'title: "Stars"',
      'summary: ""',
      '---',
      '',
      '```toml {.lock}',
      '[imports]',
      `"typerion:milo/stars" = "${HASH}"`,
      '',
      '[data]',
      `"data/stars.csv" = "${HASH}"`,
      `"data/tables/b.json" = "${OTHER_HASH}"`,
      '',
      '[cran]',
      'glue = "1.8.0"',
      '```',
      ''
    ].join('\n');
    const read = readNotebookFile(text);
    if (read.notebook === undefined) {
      throw new Error(`Expected the file to read, not ${read.problems[0].message}`);
    }
    expect(writeNotebookFile(read.notebook)).toBe(text);
  });

  it('refuses a model whose data table breaks the path rule', () => {
    const lock = {packages: {}, resolved: {}, data: {'data/.env': HASH}, kept: {}};
    expect(v.safeParse(notebookSchema.entries.lock, lock).success).toBe(false);
  });
});

describe('lock sentences', () => {
  it.each(LOCK_SENTENCES)('refuses %j, saying so', (source, message) => {
    expect(() => readLock(source, LINE)).toThrow(
      expect.objectContaining({code: 'invalid-lock-entry', line: LINE, message})
    );
  });

  it.each(MALFORMED_LOCKS)("says what's wrong with %j in its own words", source => {
    expect(() => readLock(source, LINE)).toThrow(
      expect.objectContaining({message: expect.not.stringMatching(SCHEMA_LIBRARY_WORDS)})
    );
  });

  it.each(LOCK_SENTENCES)('gives an example for %j that the lock accepts', (_source, message) => {
    const example = /such as `([^`]+)`\.$/.exec(message)?.[1]?.replaceAll('<64 hex digits>', HASH);
    if (example === undefined) {
      return;
    }
    const lock = computeExampleLock(example, message);
    expect(() => readLock(lock, LINE)).not.toThrow();
  });

  it('cuts a long name in the middle', () => {
    const name = `a${'b'.repeat(200)}z`;
    expect(() => readLock(`[npm]\n${name} = 1`, LINE)).toThrow(
      expect.objectContaining({
        message: `The lock's npm package \`abbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb…bbbbbbbbbbbbbbbbbbbz\` needs its version in quotes, such as \`name = "1.20.0"\`.`
      })
    );
  });

  it('names the line in the notebook when the lock is not TOML', () => {
    const text = [
      '---',
      'typerion: 1',
      'title: ""',
      'summary: ""',
      '---',
      '',
      '```toml {.lock}',
      '[npm]',
      'axios = ',
      '```',
      ''
    ].join('\n');
    expect(readNotebookFile(text).problems).toEqual([
      expect.objectContaining({
        code: 'lock-not-toml',
        line: 9,
        message: 'The lock isn\'t valid TOML at line 9. A table is `[name]`, and an entry is `name = "text"`.'
      })
    ]);
  });
});

describe('readLock failures', () => {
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

/** An example as the lock would hold it, under the table its sentence names. */
function computeExampleLock(example: string, message: string): string {
  if (example.startsWith('typerion:')) {
    return `[imports]\n"${example}" = "${HASH}"`;
  }
  if (example.startsWith('"typerion:')) {
    return `[imports]\n${example}`;
  }
  const table = /^The lock's `([a-z.]+)` is a table/.exec(message)?.[1];
  if (table !== undefined) {
    return `[${table}]\n${example}`;
  }
  const [, resolved, label] = /^The lock's (resolved )?(npm|PyPI|CRAN) package/.exec(message) ?? [];
  if (label === undefined) {
    throw new Error(`No table for the example in: ${message}`);
  }
  return `[${resolved === undefined ? '' : 'resolved.'}${label.toLowerCase()}]\n${example}`;
}
