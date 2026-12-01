import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {Button} from '#/Button.tsx';
import {ButtonLink} from '#/ButtonLink.tsx';
import {checkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';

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

/*
 * Tests.
 */

test('button-styled links share the action cursor while retaining native link semantics', async () => {
  const screen = await render(
    <>
      <Button>Run</Button>
      <ButtonLink href="#app">Open app</ButtonLink>
      <ButtonLink href="#app" isDisabled>
        Unavailable
      </ButtonLink>
    </>
  );

  expect(getComputedStyle(screen.getByRole('link', {name: 'Open app'}).element()).cursor).toBe(
    getComputedStyle(screen.getByRole('button', {name: 'Run'}).element()).cursor
  );
  expect(getComputedStyle(screen.getByRole('button', {name: 'Run'}).element()).cursor).toBe('default');
  expect(getComputedStyle(screen.getByRole('link', {name: 'Unavailable'}).element()).cursor).toBe('default');
});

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
