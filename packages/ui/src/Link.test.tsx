import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ButtonLink} from '#/ButtonLink.tsx';
import {Link} from '#/Link.tsx';
import {LinkProvider} from '#/LinkProvider.tsx';

/*
 * Tests.
 */

test('a link takes keyboard focus and follows the router with Enter', async () => {
  const navigate = vi.fn();
  const screen = await render(
    <LinkProvider navigate={navigate}>
      <Link href="/notebooks">Your notebooks</Link>
    </LinkProvider>
  );
  const link = screen.getByRole('link', {name: 'Your notebooks'});

  await userEvent.keyboard('{Tab}');
  await expect.element(link).toHaveFocus();
  await expect.element(link).toHaveAttribute('data-focus-visible');

  await userEvent.keyboard('{Enter}');
  expect(navigate).toHaveBeenCalledWith('/notebooks', undefined);
});

test('a button link follows the router too', async () => {
  const navigate = vi.fn();
  const screen = await render(
    <LinkProvider navigate={navigate}>
      <ButtonLink href="/new">New notebook</ButtonLink>
    </LinkProvider>
  );

  await screen.getByRole('link', {name: 'New notebook'}).click();

  expect(navigate).toHaveBeenCalledWith('/new', undefined);
});
