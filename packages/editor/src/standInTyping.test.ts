import {expect, test} from 'vite-plus/test';

import {computeTypedCharacters, splitCharacters} from '#/standInTyping.ts';

/*
 * Constants.
 */

const PLAIN = {ctrlKey: false, metaKey: false, altKey: false, isComposing: false};

/*
 * Tests.
 */

test('characters and line breaks are kept, and Backspace takes back a whole character', () => {
  const typed = ['a', ...splitCharacters('👩‍👧é')];
  expect(computeTypedCharacters(typed, {...PLAIN, key: 'Enter'})).toEqual(['a', '👩‍👧', 'é', '\n']);
  expect(computeTypedCharacters(typed, {...PLAIN, key: 'Backspace'})).toEqual(['a', '👩‍👧']);
  expect(computeTypedCharacters(typed, {...PLAIN, key: 'ß'})).toEqual(['a', '👩‍👧', 'é', 'ß']);
});

test('keys that type nothing stay with the page', () => {
  expect(computeTypedCharacters([], {...PLAIN, key: 'Backspace'})).toBeUndefined();
  expect(computeTypedCharacters(['a'], {...PLAIN, key: 'ArrowDown'})).toBeUndefined();
  expect(computeTypedCharacters(['a'], {...PLAIN, key: 's', metaKey: true})).toBeUndefined();
  expect(computeTypedCharacters(['a'], {...PLAIN, key: 'a', isComposing: true})).toBeUndefined();
});
