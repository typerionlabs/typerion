import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import {expect, onTestFinished, test} from 'vitest';

import {computeNewNotebook, readLastCellLanguage, rememberCellLanguage} from '#/newNotebook.ts';

/*
 * Constants.
 */

const LANGUAGE_KEY = 'typerion:last-cell-language';

/*
 * Tests.
 */

test.each(['ts', 'py', 'r', 'sql', 'md', 'data'] as const)(
  '%s survives browser memory and creates an empty first cell in the saved notebook',
  language => {
    const previous = localStorage.getItem(LANGUAGE_KEY);
    onTestFinished(() => {
      if (previous === null) {
        localStorage.removeItem(LANGUAGE_KEY);
      } else {
        localStorage.setItem(LANGUAGE_KEY, previous);
      }
    });
    rememberCellLanguage(language);
    const notebook = computeNewNotebook(readLastCellLanguage());
    const saved = readNotebookFile(writeNotebookFile(notebook)).notebook!;
    expect(saved.cells.map(cell => ({language: cell.language, source: cell.source}))).toEqual([
      {language, source: ''}
    ]);
  }
);

test.each([undefined, 'javascript'])('an unknown language %s starts in TypeScript', stored => {
  const previous = localStorage.getItem(LANGUAGE_KEY);
  onTestFinished(() => {
    if (previous === null) {
      localStorage.removeItem(LANGUAGE_KEY);
    } else {
      localStorage.setItem(LANGUAGE_KEY, previous);
    }
  });
  if (stored === undefined) {
    localStorage.removeItem(LANGUAGE_KEY);
  } else {
    localStorage.setItem(LANGUAGE_KEY, stored);
  }
  expect(computeNewNotebook(readLastCellLanguage()).cells[0]?.language).toBe('ts');
});
