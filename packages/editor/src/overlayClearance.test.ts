import '#/index.css';
import {createElement} from 'react';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {VIM_MODE_BAR_ATTRIBUTE} from '#/keyBindings.ts';
import {useCellAnchor} from '#/lib/cellAnchor.ts';
import {scrollClearOfOverlays} from '#/overlayClearance.ts';
import {token} from '#styled-system/tokens/index.js';

/*
 * Constants.
 */

const ROOT_FONT_SIZE = '20px';
const TALL_BAR_HEIGHT = 90;
const COVERED_TOP = 10;
const BOX_HEIGHT = 20;
const VIM_BAR_TOP = 200;
const ORIGINAL_ADDRESS = location.href;

/*
 * Tests.
 */

afterEach(() => {
  for (const element of document.querySelectorAll('[data-clearance-test]')) {
    element.remove();
  }
  document.documentElement.style.removeProperty('font-size');
  history.replaceState(undefined, '', ORIGINAL_ADDRESS);
  window.scrollTo(0, 0);
  vi.restoreAllMocks();
});

test('an initial cell fragment scrolls after mount, but renaming the cell never jumps to the new fragment', async () => {
  history.replaceState(undefined, '', '#cell-before');
  const screen = await render(createElement(LinkedCell, {name: 'before'}));
  const target = screen.getByRole('article', {name: 'Linked cell'});
  const margin = Number.parseFloat(getComputedStyle(target.element()).scrollMarginTop);
  expect(window.scrollY).toBeGreaterThan(0);
  expect(target.element().getBoundingClientRect().top).toBe(margin);

  window.scrollTo(0, 0);
  history.replaceState(undefined, '', '#cell-after');
  await screen.rerender(createElement(LinkedCell, {name: 'after'}));

  await expect.element(target).toHaveAttribute('id', 'cell-after');
  expect(window.scrollY).toBe(0);
});

test('a cell brought above the bar clears the same calculated size as a linked cell, at a larger root font', () => {
  document.documentElement.style.fontSize = ROOT_FONT_SIZE;
  const bar = createBar();
  const margin = createMarginProbe();
  const clearance = Number.parseFloat(getComputedStyle(margin).scrollMarginTop);
  const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);

  scrollClearOfOverlays(document, {top: COVERED_TOP, bottom: COVERED_TOP + BOX_HEIGHT});

  expect(clearance).toBeGreaterThan(bar.getBoundingClientRect().bottom);
  expect(scroll).toHaveBeenCalledExactlyOnceWith(0, COVERED_TOP - clearance);
});

test('a bar taller than its minimum still clears the whole bar and the floating gap', () => {
  const bar = createBar();
  bar.style.height = `${TALL_BAR_HEIGHT}px`;
  const gap = readGap();
  const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);

  scrollClearOfOverlays(document, {top: COVERED_TOP, bottom: COVERED_TOP + BOX_HEIGHT});

  expect(scroll).toHaveBeenCalledExactlyOnceWith(0, COVERED_TOP - TALL_BAR_HEIGHT - gap);
});

test('the Vim bar clears the bottom, while a box between overlays keeps its place', () => {
  createBar();
  const vimBar = document.createElement('div');
  vimBar.setAttribute(VIM_MODE_BAR_ATTRIBUTE, '');
  vimBar.dataset.clearanceTest = '';
  vimBar.style.cssText = `position:fixed;top:${VIM_BAR_TOP}px;height:20px`;
  document.body.append(vimBar);
  const clearance = Number.parseFloat(getComputedStyle(createMarginProbe()).scrollMarginTop);
  const gap = readGap();
  const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);

  scrollClearOfOverlays(document, {top: clearance, bottom: VIM_BAR_TOP - gap});
  expect(scroll).not.toHaveBeenCalled();
  scrollClearOfOverlays(document, {top: clearance, bottom: VIM_BAR_TOP + BOX_HEIGHT});
  expect(scroll).toHaveBeenCalledExactlyOnceWith(0, BOX_HEIGHT + gap);
});

/*
 * Helpers.
 */

/** @sideEffect Adds a fixed page bar. */
function createBar(): HTMLElement {
  const bar = document.createElement('header');
  bar.dataset.pageBar = '';
  bar.dataset.clearanceTest = '';
  bar.style.cssText = `position:fixed;top:0;height:${token.var('sizes.pageBar')}`;
  document.body.append(bar);
  return bar;
}

/** @sideEffect Adds a linked-cell margin probe. */
function createMarginProbe(): HTMLElement {
  const probe = document.createElement('div');
  probe.dataset.clearanceTest = '';
  probe.style.scrollMarginTop = token.var('sizes.cellScrollClearance');
  document.body.append(probe);
  return probe;
}

/** @sideEffect Measures the floating gap. */
function readGap(): number {
  const probe = document.createElement('div');
  probe.dataset.clearanceTest = '';
  probe.style.height = token.var('spacing.floating.gap');
  document.body.append(probe);
  return probe.getBoundingClientRect().height;
}

function LinkedCell({name}: {name: string}) {
  const anchor = useCellAnchor<HTMLElement>(name);
  return createElement(
    'div',
    undefined,
    createElement('div', {style: {height: '200vh'}}),
    createElement('article', {
      ...anchor,
      'aria-label': 'Linked cell',
      style: {height: `${BOX_HEIGHT}px`, scrollMarginTop: token.var('sizes.cellScrollClearance')}
    }),
    createElement('div', {style: {height: '200vh'}})
  );
}
