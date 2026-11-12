import {expect, test} from 'vitest';

import {computeNotebookCopy} from '#/notebookCopy.ts';

/*
 * Tests.
 */

test('a copy is titled as one, once, and an untitled notebook stays untitled', () => {
  expect(computeNotebookCopy(computeText('Orbits')).title).toBe('Copy of Orbits');
  expect(computeNotebookCopy(computeText('Copy of Orbits')).title).toBe('Copy of Orbits');
  expect(computeNotebookCopy(computeText('')).title).toBe('');
  expect(() => computeNotebookCopy('not a notebook')).toThrow("The notebook couldn't be read");
});

/*
 * Helpers.
 */

function computeText(title: string): string {
  return `---\ntyperion: 1\ntitle: ${JSON.stringify(title)}\nsummary: ''\n---\n\nFirst version.\n`;
}
