import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import type {RunCell} from '@typerionlabs/runtime';

import {readReaderPage} from '#/readerPage.ts';
import {prepareArticleText} from '#/readerPreparation.ts';
import {readRunSources} from '#/readerSession.ts';
import type {NotebookReaderSource, ReaderProblem} from '#/types/reader.ts';

/*
 * Constants.
 */

const PIN = 'a'.repeat(64);

/** The language a run gives a Python or R cell. */
const NATIVE_LANGUAGES = {py: 'python', r: 'r'} as const;

/** What a TypeScript or SQL cell's program holds when no compiler built it. */
const EMPTY_MODULE = 'export {};';

/**
 * A notebook that reaches every part of a stored build: a front-matter `null`, a citation, a note, a
 * formula and a broken one, a value, a cell in each language, a lock with files and a date, and keys
 * left absent.
 */
export const FIXTURE_TEXT = `---
typerion: 1
title: 'Stars, stored'
summary: 'A notebook that reaches every part of a stored build.'
reviewed: null
---

<!-- cell intro -->
A hot body's light peaks [@planck1901], at \${peak} nm.[^peak] Its ratio is $\\frac{a}{b}$, and a broken
one is $\\frac{$.

[^peak]: Wien's law gives it.

\`\`\`ts {#peak}
export const peak = 500;
\`\`\`

\`\`\`python {#hot}
hot = 6000
__all__ = ['hot']
\`\`\`

\`\`\`r {#cool}
#' @export
cool <- 3000
\`\`\`

\`\`\`sql {#rows}
select 1 as n
\`\`\`

\`\`\`bibtex {.references}
@article{planck1901,
  author = {Planck, Max},
  title = {On the law of distribution of energy in the normal spectrum},
  year = {1901}
}
\`\`\`

\`\`\`toml {.lock}
[data]
"data/stars.csv" = "${PIN}"

[later]
when = 1979-05-27
\`\`\`
`;

/** Two problems, one with TypeScript's code and one with none, as the compiler and prose give them. */
const PROBLEMS: readonly (readonly [string, readonly ReaderProblem[]])[] = [
  [
    'peak',
    [
      {
        from: 13,
        line: 1,
        column: 14,
        message: "Type 'string' is not assignable to type 'number'.",
        code: 'TS2322'
      }
    ]
  ],
  ['intro', [{from: 0, line: 1, column: 1, message: 'A citation names no source.', code: undefined}]]
];

/*
 * Helpers.
 */

/** The fixture notebook, read as a host's reviewed copy. */
export function readFixtureNotebook(text: string = FIXTURE_TEXT): Notebook {
  const notebook = readNotebookFile(text).notebook;
  if (notebook === undefined) {
    throw new Error('The reader build fixture did not read.');
  }
  return notebook;
}

/**
 * A reader's source for `notebook`, as preparation makes one, with each cell's program as a run gives
 * it and no compiler.
 * @sideEffect Loads prose renderers.
 */
export async function prepareFixtureSource(
  notebook: Notebook = readFixtureNotebook()
): Promise<NotebookReaderSource> {
  const cells = notebook.cells.map(cell => ({id: cell.name, cell}));
  const article = await prepareArticleText({cells, references: notebook.references});
  const {marks, citations, referenceProblems} = article.notebook;
  return {
    page: readReaderPage(notebook),
    program: {cells: notebook.cells.flatMap(readRunCell), moduleUrlByPackage: new Map()},
    text: {
      templates: article.templates,
      notebook: {
        marks,
        citations,
        referenceProblems: referenceProblems.map(({from, line, column, message, code}) => ({
          from,
          line,
          column,
          message,
          code
        }))
      }
    },
    sources: await readRunSources(notebook.cells, article.templates),
    problems: new Map(PROBLEMS)
  };
}

function readRunCell(cell: Notebook['cells'][number]): readonly RunCell[] {
  if (cell.language === 'md') {
    return [];
  }
  const {name, language, source} = cell;
  if (language === 'py' || language === 'r') {
    return [{name, language: NATIVE_LANGUAGES[language], source}];
  }
  return [language === 'sql' ? {name, language, javascript: EMPTY_MODULE} : {name, javascript: EMPTY_MODULE}];
}
