import {afterEach, expect, test} from 'vitest';

import {writeDraftPresentation} from '#/lib/draftCells.ts';

const PREFIX = 'typerion:draft-heading:';
const NOTEBOOK_LIMIT = 256 * 1024;
const TAB_LIMIT = 1024 * 1024;

// Presentation keys are isolated from the other suites' browser state.
const keys = new Set<string>();

afterEach(() => {
  for (const key of keys) {
    sessionStorage.removeItem(key);
  }
  keys.clear();
});

test('an oversized notebook recording preserves its last admitted heading and cells', () => {
  const key = `${PREFIX}budget-notebook`;
  keys.add(key);
  keys.add(`${key}:cells`);
  writeDraftPresentation(key, 'Remembered title');
  writeDraftPresentation(`${key}:cells`, 'Remembered cells');
  writeDraftPresentation(`${key}:cells`, 'x'.repeat(NOTEBOOK_LIMIT));
  expect(sessionStorage.getItem(key)).toBe('Remembered title');
  expect(sessionStorage.getItem(`${key}:cells`)).toBe('Remembered cells');
});

test('the tab budget bounds presentation without erasing unrelated browser state', () => {
  const preference = 'presentation-budget-preference';
  keys.add(preference);
  sessionStorage.setItem(preference, 'keep');
  for (const id of ['oldest', 'second', 'third', 'fourth', 'latest']) {
    const key = `${PREFIX}budget-${id}`;
    keys.add(key);
    writeDraftPresentation(key, id + 'x'.repeat(NOTEBOOK_LIMIT - id.length));
  }
  let presentationCharacters = 0;
  for (const key of keys) {
    if (!key.startsWith(PREFIX)) {
      continue;
    }
    presentationCharacters += sessionStorage.getItem(key)?.length ?? 0;
  }
  expect(presentationCharacters).toBeLessThanOrEqual(TAB_LIMIT);
  expect(sessionStorage.getItem(`${PREFIX}budget-latest`)).toBe(
    'latest' + 'x'.repeat(NOTEBOOK_LIMIT - 'latest'.length)
  );
  expect(sessionStorage.getItem(preference)).toBe('keep');
});
