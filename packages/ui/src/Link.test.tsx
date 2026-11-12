import '#/index.css';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ButtonLink} from '#/ButtonLink.tsx';
import {Link} from '#/Link.tsx';
import {LinkProvider} from '#/LinkProvider.tsx';
import {emulateTouchScreen} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

const LONG_LABEL = 'Every case this notebook was reported in, oldest first, with what was decided';

/** Narrower than `LONG_LABEL` on one line, so it wraps. */
const NARROW_COLUMN_PX = 160;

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

test('on a fine pointer a standalone link draws as an inline one does', async () => {
  const screen = await render(
    <p>
      <Link href="/cases/1" placement="standalone">
        Case
      </Link>{' '}
      <Link href="/cases/2">Case</Link>
    </p>
  );
  const [standalone, inline] = screen.getByRole('link').elements();

  expect(standalone!.getBoundingClientRect().height).toBe(inline!.getBoundingClientRect().height);
  expect(standalone!.getBoundingClientRect().width).toBe(inline!.getBoundingClientRect().width);
  expect(getComputedStyle(standalone!).display).toBe('inline');
});

test("on a touch screen a short standalone link is a finger's reach both ways", async () => {
  await emulateTouchScreen();
  const screen = await render(
    <Link href="/cases/1" placement="standalone">
      Case
    </Link>
  );
  const box = screen.getByRole('link').element().getBoundingClientRect();

  expect(box.height).toBe(TOUCH_TARGET_PX);
  expect(box.width).toBe(TOUCH_TARGET_PX);
});

test('on a touch screen a long standalone label wraps inside its box, which grows taller', async () => {
  await emulateTouchScreen();
  const screen = await render(
    <div style={{width: NARROW_COLUMN_PX}}>
      <Link href="/cases" placement="standalone">
        {LONG_LABEL}
      </Link>
    </div>
  );
  const link = screen.getByRole('link').element();
  const box = link.getBoundingClientRect();

  // One box around every line, rather than a box per line as running text has.
  expect(link.getClientRects()).toHaveLength(1);
  expect(box.width).toBeLessThanOrEqual(NARROW_COLUMN_PX);
  expect(box.height).toBeGreaterThan(TOUCH_TARGET_PX);
});

test('on a touch screen an inline link in a sentence keeps its line', async () => {
  await emulateTouchScreen();
  const screen = await render(
    <p>
      Read the <Link href="/guide">guide</Link> first.
    </p>
  );
  const link = screen.getByRole('link').element();

  expect(getComputedStyle(link).display).toBe('inline');
  expect(link.getBoundingClientRect().height).toBeLessThan(TOUCH_TARGET_PX);
});
