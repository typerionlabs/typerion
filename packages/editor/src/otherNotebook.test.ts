import {expect, it} from 'vitest';

import {describeNotANotebook, writeConvertPrompt, writeOtherNotebookNote} from '#/otherNotebook.ts';

/*
 * Constants.
 */

const ORIGIN = 'http://mac.tail1234.ts.net:5173';

/*
 * Tests.
 */

it('names the tool in the note and the prompt, and points the prompt at the guide on this origin', () => {
  const other = {kind: 'jupyter', fileName: 'stars.ipynb'} as const;

  expect(writeOtherNotebookNote(other)).toBe(
    'stars.ipynb is a Jupyter notebook. Your agent can convert it into a Typerion notebook. Give it this prompt:'
  );
  expect(writeConvertPrompt(other, ORIGIN)).toBe(
    `Convert my Jupyter notebook stars.ipynb into a Typerion notebook. Read ${ORIGIN}/guide/converting.md first and follow it. Save it as a .typerion.md file I can open here, and tell me anything that couldn't come across.`
  );
});

it('keeps a file name that holds a blank as written', () => {
  const prompt = writeConvertPrompt({kind: 'marimo', fileName: '{origin}$&.py'}, ORIGIN);

  expect(prompt).toMatch(/^Convert my marimo notebook \{origin\}\$&\.py into a Typerion notebook\. /);
});

it('says a Python file is no notebook, and leaves any other file to its line', () => {
  expect(describeNotANotebook('script.PY')).toBe("script.PY isn't a Typerion, Jupyter or marimo notebook.");
  expect(describeNotANotebook('list.txt')).toBeUndefined();
});
