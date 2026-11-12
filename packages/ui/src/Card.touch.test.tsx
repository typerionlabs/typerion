import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Card} from '#/Card.tsx';
import {CardGrid} from '#/CardGrid.tsx';
import {LinkProvider} from '#/LinkProvider.tsx';
import {tapFinger} from '#/pointer.fixture.ts';

/*
 * Tests.
 */

test('a tap on a touch screen leaves no hover look behind', async () => {
  // A mouse resting where the card draws would hover it, whatever the finger does.
  await userEvent.hover(document.documentElement, {position: {x: 0, y: 0}});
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
