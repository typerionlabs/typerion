import '#/index.css';
import axe from 'axe-core';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {Card} from '#/Card.tsx';
import {CardGrid} from '#/CardGrid.tsx';
import {LinkProvider} from '#/LinkProvider.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';
import {
  computePointAlong,
  emulateTouchScreen,
  pressMouse,
  releaseMouse,
  tapFinger
} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

const DESCRIPTION = 'A chart as an input, picked from the same way in every chart library and language.';

/** Two cards side by side need twice `card.min`, 22rem, and the grid's gap between them. */
const TWO_COLUMN_WIDTH = 2 * 22 * 16 + 12;

/*
 * Tests.
 */

afterEach(async () => {
  await emulateReaderMode('light');
});

test("a card's link is named by its title alone and described by its description", async () => {
  const screen = await render(
    <CardGrid label="Examples">
      <Card href="/examples/charts" title="Charts" description={DESCRIPTION} preview={<img alt="" />} />
      <Card href="/math/constants" title="Mathematical constants" description="" />
    </CardGrid>
  );
  const charts = screen.getByRole('link', {name: 'Charts', exact: true});
  await expect.element(charts).toHaveAccessibleDescription(DESCRIPTION);
  // An empty description draws no line and describes nothing.
  const constants = screen.getByRole('link', {name: 'Mathematical constants'});
  expect(constants.element().getAttribute('aria-describedby')).toBeNull();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test('a card follows the router from the keyboard and from a press on its preview', async () => {
  const navigate = vi.fn();
  const screen = await render(
    <LinkProvider navigate={navigate}>
      <CardGrid label="Examples">
        <Card href="/examples/charts" title="Charts" preview={<img alt="" width={40} height={21} />} />
      </CardGrid>
    </LinkProvider>
  );
  const link = screen.getByRole('link', {name: 'Charts'});

  await userEvent.keyboard('{Tab}');
  await expect.element(link).toHaveAttribute('data-focus-visible');
  await userEvent.keyboard('{Enter}');
  // A press lands where the preview is drawn, on the link stretched over it.
  await userEvent.click(screen.container.querySelector('img')!, {force: true});

  expect(navigate.mock.calls).toEqual([
    ['/examples/charts', undefined],
    ['/examples/charts', undefined]
  ]);
});

test('cards sit two a row at most, and one a row where two would not fit', async () => {
  const screen = await render(
    <CardGrid label="Examples">
      <Card href="/a" title="A" />
      <Card href="/b" title="B" />
      <Card href="/c" title="C" />
    </CardGrid>
  );
  const [first, second, third] = screen.getByRole('listitem').elements();

  await page.viewport(TWO_COLUMN_WIDTH + 200, 800);
  expect(second!.getBoundingClientRect().top).toBe(first!.getBoundingClientRect().top);
  expect(third!.getBoundingClientRect().top).toBeGreaterThan(first!.getBoundingClientRect().top);

  await page.viewport(TWO_COLUMN_WIDTH - 100, 800);
  expect(second!.getBoundingClientRect().top).toBeGreaterThan(first!.getBoundingClientRect().top);
});

test('in forced colors, where tints are dropped, a hover and a press still show by the edge, and focus by its ring', async () => {
  await emulateReaderMode('forced colors');
  const screen = await render(
    <LinkProvider navigate={() => undefined}>
      <CardGrid label="Examples">
        <Card href="/examples/charts" title="Charts" />
      </CardGrid>
    </LinkProvider>
  );
  const card = screen.getByRole('listitem').element();
  const rest = getComputedStyle(card).borderColor;

  // From the page's corner, so the pointer crosses onto the card wherever an earlier test left it.
  await userEvent.hover(document.documentElement, {position: {x: 0, y: 0}});
  await userEvent.hover(card);
  expect(getComputedStyle(card).borderColor).not.toBe(rest);
  const center = computePointAlong(card, 1 / 2);
  await pressMouse(center);
  expect(getComputedStyle(card).borderColor).not.toBe(rest);
  await releaseMouse(center);

  // The press left focus on the link, and a key makes it the keyboard's focus, which shows the ring.
  await userEvent.keyboard('{ArrowRight}');
  expect(getComputedStyle(card).outlineStyle).toBe('solid');
});

// Last, since after a finger taps, this page registers no later mouse hover.
test('a tap on a touch screen leaves no hover look behind', async () => {
  // A mouse resting where the card draws would hover it, whatever the finger does.
  await userEvent.hover(document.documentElement, {position: {x: 0, y: 0}});
  await emulateTouchScreen();
  const screen = await render(
    <LinkProvider navigate={() => undefined}>
      <CardGrid label="Examples">
        <Card href="/examples/charts" title="Charts" />
      </CardGrid>
    </LinkProvider>
  );
  const link = screen.getByRole('link', {name: 'Charts'}).element();
  const card = screen.getByRole('listitem').element();
  const rest = getComputedStyle(card).borderColor;

  await tapFinger(card);

  expect(link.hasAttribute('data-hovered')).toBe(false);
  expect(getComputedStyle(card).borderColor).toBe(rest);
});
