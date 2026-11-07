import {expect, it} from 'vitest';

import {computeNotebookFileName} from '#/lib/notebookDownload.ts';

/*
 * Tests.
 */

it('keeps an authored title inside one portable notebook file name', () => {
  expect(computeNotebookFileName('../Forecast: April\\May?')).toBe('forecast-april-may.typerion.md');
});

it('gives a title without portable characters a usable notebook file name', () => {
  expect(computeNotebookFileName('🌌')).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*\.typerion\.md$/);
});
