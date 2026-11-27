import '#/index.css';
import axe from 'axe-core';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {checkGlyph, chevronRightGlyph, robotGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** Wider than a short label, its icon and its padding, so the two have room on both sides. */
const ROOMY_BUTTON_PX = 240;

/** A floor a caller holds a truncating label to, wider than the row it sits in. */
const LABEL_FLOOR_PX = 120;

const FLOORED_ROW_PX = 80;

/** Rounding a browser leaves between boxes that should line up. */
const LAYOUT_SLACK_PX = 0.5;

const TEXT_COLUMN_WIDTHS = [320, 390, 1280];
const PAGE_GUTTER_PX = 16;

/*
 * Tests.
 */

test('a truncating button wider than its label and icon keeps the two centered together', async () => {
  const screen = await render(
    <Button labelOverflow="truncates" style={{width: `${ROOMY_BUTTON_PX}px`}}>
      <span>Orbits</span>
      <Icon glyph={checkGlyph} />
    </Button>
  );
  const button = screen.getByRole('button', {name: 'Orbits'}).element();
  const content = readContentBox(button);
  const first = screen.getByText('Orbits', {exact: true}).element().getBoundingClientRect();
  const last = button.querySelector('svg')!.getBoundingClientRect();

  expect(Math.abs(first.left - content.left - (content.right - last.right))).toBeLessThanOrEqual(
    LAYOUT_SLACK_PX
  );
  expect(last.left).toBeGreaterThanOrEqual(first.right);
});

test('a truncating label held wider than its button keeps its first letter in view', async () => {
  const screen = await render(
    <div style={{display: 'flex', width: `${FLOORED_ROW_PX}px`}}>
      <Button labelOverflow="truncates">
        <span style={{minWidth: `${LABEL_FLOOR_PX}px`}}>Orbits of the moons</span>
        <Icon glyph={checkGlyph} />
      </Button>
    </div>
  );
  const button = screen.getByRole('button', {name: 'Orbits of the moons'}).element();

  expect(button.getBoundingClientRect().width).toBeLessThan(LABEL_FLOOR_PX);
  expect(
    screen.getByText('Orbits of the moons', {exact: true}).element().getBoundingClientRect().left
  ).toBeGreaterThanOrEqual(readContentBox(button).left - LAYOUT_SLACK_PX);
});

test('a truncating label keeps accented capitals and descenders inside its clip', async () => {
  const label = 'Égypt typography';
  const screen = await render(
    <Button labelOverflow="truncates">
      <span>{label}</span>
      <Icon glyph={checkGlyph} />
    </Button>
  );
  await document.fonts.ready;
  const text = screen.getByText(label, {exact: true}).element();
  const style = getComputedStyle(text);
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const ink = context.measureText(label);
  for (let ancestor: Element | null = text; ancestor !== null; ancestor = ancestor.parentElement) {
    if (getComputedStyle(ancestor).overflowY !== 'visible') {
      expect(ancestor.getBoundingClientRect().height).toBeGreaterThanOrEqual(
        ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent
      );
    }
  }
});

test.each(TEXT_COLUMN_WIDTHS)('a text row bleeds without moving prose or scrolling at %i px', async width => {
  const originalViewport = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(originalViewport.width, originalViewport.height));
  await page.viewport(width, originalViewport.height);
  const screen = await render(
    <main style={{width: width - PAGE_GUTTER_PX * 2, marginInline: PAGE_GUTTER_PX}}>
      <p>Choose your agent for setup.</p>
      <Button variant="textRow" aria-expanded={false}>
        <Icon glyph={robotGlyph} />
        <span className={css({flex: '1', textAlign: 'start'})}>Claude Code</span>
        <Icon glyph={chevronRightGlyph} />
      </Button>
      <p>Write notebooks from your terminal.</p>
    </main>
  );
  const button = screen.getByRole('button', {name: 'Claude Code'}).element();
  const prose = screen.getByText('Choose your agent for setup.').element().getBoundingClientRect();
  const row = button.getBoundingClientRect();
  const icons = button.querySelectorAll('svg');
  const first = icons[0]!.getBoundingClientRect();
  const last = icons[1]!.getBoundingClientRect();
  expect(first.left).toBeCloseTo(prose.left);
  expect(last.right).toBeCloseTo(prose.right);
  expect(row.left).toBeLessThan(prose.left);
  expect(row.right).toBeGreaterThan(prose.right);
  expect(first.left - row.left).toBeCloseTo(row.right - last.right);
  const rest = getComputedStyle(button).backgroundImage;
  await userEvent.hover(button);
  await expect.poll(() => getComputedStyle(button).backgroundImage).not.toBe(rest);
  await userEvent.unhover(button);
  await userEvent.keyboard('{Tab}');
  await expect.element(button).toHaveFocus();
  const focus = getComputedStyle(button);
  const ringReach = Number.parseFloat(focus.outlineWidth) + Number.parseFloat(focus.outlineOffset);
  expect(focus.outlineStyle).toBe('solid');
  expect(row.left - ringReach).toBeGreaterThan(0);
  expect(row.right + ringReach).toBeLessThan(width);
  expect(document.documentElement.scrollWidth).toBe(width);
  expect(button.getBoundingClientRect().toJSON()).toEqual(row.toJSON());
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

/*
 * Helpers.
 */

/** The button's box inside its border and padding, where its row lays out. */
function readContentBox(button: Element): {left: number; right: number} {
  const box = button.getBoundingClientRect();
  const style = getComputedStyle(button);
  return {
    left: box.left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft),
    right: box.right - Number.parseFloat(style.borderRightWidth) - Number.parseFloat(style.paddingRight)
  };
}
