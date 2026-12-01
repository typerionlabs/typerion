import '#/index.css';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {Link} from '#/Link.tsx';
import {TaggedWordmark} from '#/TaggedWordmark.tsx';
import {Wordmark} from '#/Wordmark.tsx';

/*
 * Tests.
 */

test('the tag sits after the lockup without resizing it or the line it shares', async () => {
  const screen = await render(
    <div>
      <span data-testid="plain">
        <Wordmark />
      </span>
      <span data-testid="tagged">
        <TaggedWordmark tag=".ai" />
      </span>
    </div>
  );
  await document.fonts.load('13px Michroma', 'TYPERION');
  const plain = screen.getByTestId('plain').element().querySelector('[role="img"]')!.getBoundingClientRect();
  const tagged = screen.getByTestId('tagged');
  const lockup = tagged.element().querySelector('[role="img"]')!.getBoundingClientRect();
  const tag = tagged.getByText('.ai', {exact: true}).element().getBoundingClientRect();
  expect({width: lockup.width, height: lockup.height}).toEqual({width: plain.width, height: plain.height});
  expect(tagged.element().firstElementChild!.getBoundingClientRect().height).toBe(plain.height);
  expect(tag.left).toBeGreaterThan(lockup.right);
  expect(tag.height).toBeLessThanOrEqual(lockup.height);
});

test('a link around the tagged lockup is named for the brand and the tag, and passes axe', async () => {
  const screen = await render(
    <Link href="/">
      <TaggedWordmark tag=".ai" />
    </Link>
  );
  await expect.element(screen.getByRole('link', {name: 'Typerion .ai', exact: true})).toBeVisible();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
