import '#/index.css';
import axe from 'axe-core';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {Card} from '#/Card.tsx';
import {CardGrid} from '#/CardGrid.tsx';
import {LinkProvider} from '#/LinkProvider.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';
import {computePointAlong, hoverMouse, moveMouse, pressMouse, releaseMouse} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

const DESCRIPTION = 'One pick across chart libraries and languages, with zoom, pan and 3D.';

/** Two cards side by side need twice `card.min`, 22rem, and the grid's gap between them. */
const TWO_COLUMN_WIDTH = 2 * 22 * 16 + 12;

/** Where a test parks the mouse first, so it crosses onto the card wherever an earlier test left it. */
const PAGE_CORNER = {x: 0, y: 0};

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
      <Card href="/constants/math" title="Mathematical constants" description="" />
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

test.each([
  {title: 'Orbit periods', description: undefined},
  {
    title: 'Comparing the orbital periods of planets around other stars',
    description: DESCRIPTION.repeat(4)
  }
])('a preview reserves its complete streamed content: $title', async ({title, description}) => {
  const screen = await render(
    <CardGrid label="Published notebooks">
      <Card
        href="/notebooks/orbits"
        title={title}
        description={description}
        preview={<img alt="" width={40} height={21} />}
      />
    </CardGrid>
  );
  const card = screen.getByRole('listitem').element();
  const children = [...card.childNodes];
  for (const width of [1440, 390]) {
    await page.viewport(width, 1000);
    const completeHeight = card.getBoundingClientRect().height;
    card.replaceChildren();
    try {
      expect(card.getBoundingClientRect().height).toBe(completeHeight);
      card.append(children[0]!);
      expect(card.getBoundingClientRect().height).toBe(completeHeight);
    } finally {
      card.replaceChildren(...children);
    }
  }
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

  await moveMouse(PAGE_CORNER);
  await hoverMouse(card);
  expect(getComputedStyle(card).borderColor).not.toBe(rest);
  const center = computePointAlong(card, 1 / 2);
  await pressMouse(center);
  expect(getComputedStyle(card).borderColor).not.toBe(rest);
  await releaseMouse(center);

  // The press left focus on the link, and a key makes it the keyboard's focus, which shows the ring.
  await userEvent.keyboard('{ArrowRight}');
  expect(getComputedStyle(card).outlineStyle).toBe('solid');
});
