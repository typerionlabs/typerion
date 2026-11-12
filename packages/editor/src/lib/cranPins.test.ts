import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computeCranPinUpdates, readCranPins} from '#/lib/cranPins.ts';

/*
 * Constants.
 */

const LONG = 'x'.repeat(1001);

/** Each way a CRAN pin fails the run's schema, with its sentence word for word. */
const CRAN_SENTENCES: readonly (readonly [lock: string, sentence: string])[] = [
  [
    'glue = "not a version"',
    "The lock's CRAN version for `glue`, `not a version`, isn't a version. Write digits joined by dots or dashes, such as `1.8.0`."
  ],
  [
    '9glue = "1.8.0"',
    "The lock's CRAN package `9glue` isn't a package name. Start with a letter, then use letters, digits and dots, such as `data.table`."
  ],
  [
    `${LONG} = "1.8.0"`,
    "The lock's CRAN package `xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…xxxxxxxxxxxxxxxxxxxx` is longer than 1,000 characters. Use the package's name and version as CRAN lists them."
  ],
  [
    `glue = "1.${'0'.repeat(1000)}"`,
    "The lock's CRAN version for `glue`, `1.000000000000000000000000000000…00000000000000000000`, is longer than 1,000 characters. Use the package's name and version as CRAN lists them."
  ],
  [
    Array.from({length: 2001}, (_, index) => `p${index} = "1.0"`).join('\n'),
    'A run can pin at most 2,000 CRAN packages. Remove the ones no R cell loads.'
  ]
];

const SCHEMA_LIBRARY_WORDS = /Invalid|Expected|received|\/\^|×|→/;

const GLUE = {version: '1.8.0', sha256: 'a'.repeat(64)};
const RLANG = {version: '1.1.4', sha256: 'b'.repeat(64)};

/*
 * Tests.
 */

describe('readCranPins', () => {
  it.each(CRAN_SENTENCES)('refuses a lock with %s, saying so', (lock, sentence) => {
    const read = readCranPins(readNotebookWithCran(lock));
    expect(read).toEqual({kind: 'refused', reason: sentence});
    expect(sentence).not.toMatch(SCHEMA_LIBRARY_WORDS);
  });

  it.each([
    [
      'glue = {version = "1.8.0", sha256 = "XYZ"}',
      "The lock's CRAN package `glue` needs its `sha256` as 64 lowercase hex digits."
    ],
    ['glue = 3', 'The lock\'s CRAN package `glue` needs its version in quotes, such as `glue = "1.8.0"`.'],
    [
      'glue = {version = "1.8.0", sha256 = 3}',
      "The lock's CRAN package `glue` needs its `sha256` as 64 lowercase hex digits."
    ]
  ])("leaves %s to the format's reader, which refuses it first in its own words", (lock, sentence) => {
    expect(readNotebookFile(createNotebookText(lock)).problems).toEqual([
      expect.objectContaining({message: sentence})
    ]);
  });

  it.each(['glue = "1.8.0"', '"data.table" = "1.8.0"'])('accepts the example in %s', lock => {
    expect(readCranPins(readNotebookWithCran(lock)).kind).toBe('pins');
  });
});

describe('computeCranPinUpdates', () => {
  it('pins what the cell loads as a root, and every install in the resolved table', () => {
    const notebook = readNotebookWithLock('library(glue)', '');

    expect(computeCranPinUpdates(notebook, 'plot', {glue: GLUE, rlang: RLANG})).toEqual({
      packages: {cran: {glue: GLUE}},
      resolved: {cran: {glue: GLUE, rlang: RLANG}}
    });
  });

  it('keeps a pin as the author wrote it, and adds only the names the lock lacks', () => {
    const notebook = readNotebookWithLock('library(glue)', '[cran]\nglue = "1.8.0"');

    expect(computeCranPinUpdates(notebook, 'plot', {glue: GLUE, rlang: RLANG})).toEqual({
      packages: {cran: {glue: {version: '1.8.0', sha256: undefined}}},
      resolved: {cran: {rlang: RLANG}}
    });
  });

  it('changes nothing for a run that installs only what the lock pins', () => {
    const notebook = readNotebookWithLock(
      'library(glue)',
      `[cran]\nglue = {version = "1.8.0", sha256 = "${GLUE.sha256}"}\n\n[resolved.cran]\nrlang = {version = "1.1.4", sha256 = "${RLANG.sha256}"}`
    );

    expect(computeCranPinUpdates(notebook, 'plot', {glue: GLUE, rlang: RLANG})).toBeUndefined();
  });

  it('adds nothing for a cell of an imported notebook, whose own lock governs it', () => {
    const notebook = readNotebookWithLock('library(glue)', '');

    expect(computeCranPinUpdates(notebook, 'typerion.lab.fits.plot', {glue: GLUE})).toBeUndefined();
  });
});

/*
 * Helpers.
 */

function readNotebookWithCran(lock: string): Notebook {
  const read = readNotebookFile(createNotebookText(lock));
  if (read.notebook === undefined) {
    throw new Error(`Expected the notebook to read, not ${read.problems[0].message}`);
  }
  return read.notebook;
}

function readNotebookWithLock(source: string, lock: string): Notebook {
  const read = readNotebookFile(
    `---\ntyperion: 1\n---\n\n\`\`\`r {#plot}\n${source}\n\`\`\`\n\n\`\`\`toml {.lock}\n${lock}\n\`\`\`\n`
  );
  if (read.notebook === undefined) {
    throw new Error(`Expected the notebook to read, not ${read.problems[0].message}`);
  }
  return read.notebook;
}

/** A notebook with an R cell and `lock` under its `[cran]` table. TOML keys are always text. */
function createNotebookText(lock: string): string {
  return `---\ntyperion: 1\n---\n\n\`\`\`r {#plot}\nx <- 1\n\`\`\`\n\n\`\`\`toml {.lock}\n[cran]\n${lock}\n\`\`\`\n`;
}
