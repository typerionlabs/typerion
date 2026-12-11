import {describe, expect, it} from 'vite-plus/test';

import {
  describeDataPathProblem,
  findDataPathCollision,
  findDataPathProblem,
  MAX_DATA_PATH_LENGTH
} from '#/dataPath.ts';

/*
 * Constants.
 */

/** 214 characters, with folders in the middle that a shortened subject leaves out. */
const LONG_PATH = `data/${'tables/'.repeat(27)}q1/readings-2024.csv`;

/** One path per rule, with the sentence the lock shows for it, word for word. */
const RULE_SENTENCES: readonly (readonly [path: string, sentence: string])[] = [
  [
    'stars.csv',
    "`stars.csv` isn't in the notebook's `data/` folder. Name it from there, such as `data/stars.csv`."
  ],
  [
    'data/../secret.csv',
    '`data/../secret.csv` has an empty, `.` or `..` part. Name each folder and then the file, such as `data/tables/stars.csv`.'
  ],
  [
    'data/My Data.csv',
    "`data/My Data.csv` has a character a path here can't use. Use unaccented letters, digits, `.`, `_` and `-`, such as `data/My-Data.csv`."
  ],
  [
    'data/.env',
    '`data/.env` starts a part with a dot, which hides it in a downloaded folder. Drop the dot, such as `data/env`.'
  ],
  ['data/con.csv', '`data/con.csv` is named `con`, which Windows keeps for a device. Rename it.'],
  [
    'data/stars.',
    '`data/stars.` ends a part with a dot, which Windows removes. Leave the dot off, such as `data/stars`.'
  ],
  [
    LONG_PATH,
    "`data/…/readings-2024.csv` is 214 characters, and a downloaded folder can't unpack more than 200 on Windows. Use a shorter path."
  ]
];

const SUGGESTION = /such as `([^`]+)`\.$/;

/*
 * Tests.
 */

describe('findDataPathProblem', () => {
  it.each(['data/stars.csv', 'data/sub/b.json', 'data/2024_Q1-sales.csv', 'data/console.csv'])(
    'accepts %s',
    path => {
      expect(findDataPathProblem(path)).toBeUndefined();
    }
  );

  it.each([
    ['data', "isn't in the notebook's"],
    ['/data/a.csv', "isn't in the notebook's"],
    ['Data/a.csv', "isn't in the notebook's"],
    [String.raw`data\a.csv`, "isn't in the notebook's"],
    ['data/', 'has an empty'],
    ['data//a.csv', 'has an empty'],
    ['data/./a.csv', 'has an empty'],
    ['data/sub/', 'has an empty'],
    [String.raw`data/a\b.csv`, 'has a character'],
    ['data/C:a.csv', 'has a character'],
    ['data/é.csv', 'has a character'],
    ['data/.hidden/a.csv', 'starts a part with a dot'],
    ['data/stars.', 'ends a part with a dot'],
    ['data/tables./a.csv', 'ends a part with a dot'],
    ['data/CON', 'is named `CON`'],
    ['data/com0.csv', 'is named `com0`'],
    ['data/lpt9.tar.gz', 'is named `lpt9`'],
    ['data/nul/a.csv', 'is named `nul`']
  ])('refuses %s by the rule it breaks', (path, phrase) => {
    expect(findDataPathProblem(path)).toContain(phrase);
  });

  it('refuses one character over the limit and accepts the limit', () => {
    const atLimit = `data/${'a'.repeat(MAX_DATA_PATH_LENGTH - 5)}`;
    expect(findDataPathProblem(atLimit)).toBeUndefined();
    expect(findDataPathProblem(`${atLimit}a`)).toBeDefined();
  });
});

describe('each rule and its sentence', () => {
  it.each(RULE_SENTENCES)('describes %s', (path, sentence) => {
    expect(describeDataPathProblem(path)).toBe(sentence);
  });

  it.each(RULE_SENTENCES)("reads right inside a host's sentence, naming %s once", path => {
    const wrapped = `\`${path}\` can't be a file's path: ${findDataPathProblem(path) ?? ''}`;
    expect(wrapped.split(`\`${path}\``)).toHaveLength(2);
    expect(wrapped).toMatch(/: it /);
  });
});

describe('computed suggestions', () => {
  it.each([
    'data/My Data.csv',
    'data/é.csv',
    'data/ /a.csv',
    'data/a /b.csv',
    'data/ a.csv',
    String.raw`data/a\b.csv`,
    'data/...',
    'data/.env',
    'data/.a/.b.csv',
    'data/a./b..',
    'data/...x.',
    'stars.csv',
    '/data/a.csv',
    'data',
    'tables/stars.csv'
  ])('suggests a path the rule accepts for %s', path => {
    const suggested = SUGGESTION.exec(findDataPathProblem(path) ?? '')?.[1];
    expect(suggested).toBeDefined();
    expect(findDataPathProblem(suggested ?? '')).toBeUndefined();
  });

  it('keeps what the author wrote where it can', () => {
    expect(findDataPathProblem('data/Météo 2024.csv')).toContain('such as `data/Meteo-2024.csv`');
    expect(findDataPathProblem('tables/stars.csv')).toContain('such as `data/tables/stars.csv`');
  });
});

describe('findDataPathCollision', () => {
  it('names both paths that differ only in case', () => {
    expect(findDataPathCollision(['data/A.csv', 'data/b.csv', 'data/a.csv'])).toBe(
      '`data/A.csv` and `data/a.csv` differ only in case, so a downloaded folder can hold only one. Rename one of them.'
    );
  });

  it.each([[['data/a', 'data/a/b.csv']], [['data/A/b.csv', 'data/a']]])(
    'names a file named like a folder another path needs, in %j',
    paths => {
      expect(findDataPathCollision(paths)).toMatch(/needs a folder by that name/);
    }
  );

  it('names two spellings of one folder', () => {
    expect(findDataPathCollision(['data/A/x.csv', 'data/b.csv', 'data/a/y.csv'])).toMatch(
      /^`data\/A\/x.csv` and `data\/a\/y.csv` spell one folder two ways/
    );
    expect(findDataPathCollision(['data/t/A/x.csv', 'data/t/a/y.csv'])).toMatch(/spell one folder two ways/);
  });

  it('accepts files that spell their folder alike', () => {
    expect(findDataPathCollision(['data/a/x.csv', 'data/a/y.csv'])).toBeUndefined();
  });

  it('accepts distinct paths, and files sharing a folder', () => {
    expect(
      findDataPathCollision(['data/a.csv', 'data/a.json', 'data/t/a.csv', 'data/t/b.csv', 'data/ab/c'])
    ).toBeUndefined();
  });
});
