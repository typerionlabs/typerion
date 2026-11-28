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
    container.querySelector(
      'script, iframe, img, input:not([readonly][inert]), [autofocus], [id], [onclick], [contenteditable], [href]'
    )
  ).toBeNull();
});

test('a cached grid keeps its tracks and virtual row geometry without admitting resource styles', () => {
  sessionStorage.setItem(
    `${SNAPSHOT_KEY}:cells`,
    `<div style="--data-column-tracks: var(--data-row-header) 12ch 8ch; --data-viewport-rows: 14; --data-body-height: calc(var(--data-row-height) * 365); --unknown: 99px"><div style="--data-row-offset: calc(var(--data-row-height) * 2)">A row</div><input class="search" type="search" placeholder="Find in table" value="private" autofocus oninput="alert(1)" formaction="https://example.test/track" style="display: inline-block; box-sizing: border-box; width: 240px; height: 32px"><input type="hidden" style="height: 40px"><div style="--data-body-height: url(https://example.test/track)">Unsafe</div></div>`
  );
  onTestFinished(() => sessionStorage.removeItem(`${SNAPSHOT_KEY}:cells`));
  const container = document.createElement('div');
  container.innerHTML = readDraftCells(SNAPSHOT_KEY);
  const grid = container.firstElementChild as HTMLElement;
  expect(grid.style.getPropertyValue('--data-column-tracks')).toBe('var(--data-row-header) 12ch 8ch');
  expect(grid.style.getPropertyValue('--data-viewport-rows')).toBe('14');
  expect(grid.style.getPropertyValue('--data-body-height')).toBe('calc(var(--data-row-height) * 365)');
  expect(grid.style.getPropertyValue('--unknown')).toBe('');
  const row = grid.firstElementChild as HTMLElement;
  expect(row.style.getPropertyValue('--data-row-offset')).toBe('calc(var(--data-row-height) * 2)');
  const search = grid.querySelector<HTMLInputElement>('.search')!;
  expect(search.tagName).toBe('INPUT');
  expect(search.type).toBe('search');
  expect(search.placeholder).toBe('Find in table');
  expect(search.readOnly).toBe(true);
  expect(search.inert).toBe(true);
  expect(search.style.width).toBe('240px');
  expect(search.style.height).toBe('32px');
  expect(search.textContent).toBe('');
  expect(search.matches('[value], [autofocus], [oninput], [formaction], [id]')).toBe(false);
  expect(grid.querySelectorAll('input')).toHaveLength(1);
  expect(grid.lastElementChild?.getAttribute('style')).toBeNull();
});

test('a different notebook or owner cannot read another recording', () => {
  sessionStorage.setItem(`${SNAPSHOT_KEY}:cells`, '<p>Private cells</p>');
  onTestFinished(() => sessionStorage.removeItem(`${SNAPSHOT_KEY}:cells`));
  expect(readDraftCells(`${SNAPSHOT_KEY}:other-owner`)).toBe('');
  expect(readDraftCells(undefined)).toBe('');
});
