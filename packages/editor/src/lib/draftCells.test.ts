import {expect, onTestFinished, test} from 'vitest';

import {readDraftCells} from '#/lib/draftCells.ts';

/*
 * Constants.
 */

const SNAPSHOT_KEY = 'typerion:draft-heading:recording-test';

/*
 * Tests.
 */

test('a stored recording keeps cell text without restoring executable content, controls or floating UI', () => {
  sessionStorage.setItem(
    `${SNAPSHOT_KEY}:cells`,
    `<ol class="cells"><li data-cell="first"><div class="cm-content" contenteditable="true" onclick="alert(1)" id="first" style="height: 80px; background: url(https://example.test/track)">export const answer = 43;</div><script>alert(1)</script><iframe src="https://example.test"></iframe><img src="https://example.test/track" onerror="alert(1)"><a href="javascript:alert(1)">A link</a><input autofocus><div popover>Floating detail</div><div role="tooltip">A tip</div><div class="cm-tooltip">Type information</div></li></ol>`
  );
  onTestFinished(() => sessionStorage.removeItem(`${SNAPSHOT_KEY}:cells`));
  const container = document.createElement('div');
  container.innerHTML = readDraftCells(SNAPSHOT_KEY);
  expect(container.querySelector('[data-cell="first"]')?.textContent).toBe('export const answer = 43;A link');
  expect(container.querySelector('.cm-content')?.getAttribute('style')).toBe('height: 80px;');
  expect(
    container.querySelector('script, iframe, img, input, [id], [onclick], [contenteditable], [href]')
  ).toBeNull();
});

test('a different notebook or owner cannot read another recording', () => {
  sessionStorage.setItem(`${SNAPSHOT_KEY}:cells`, '<p>Private cells</p>');
  onTestFinished(() => sessionStorage.removeItem(`${SNAPSHOT_KEY}:cells`));
  expect(readDraftCells(`${SNAPSHOT_KEY}:other-owner`)).toBe('');
  expect(readDraftCells(undefined)).toBe('');
});
