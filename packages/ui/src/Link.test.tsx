import '#/index.css';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ButtonLink} from '#/ButtonLink.tsx';
import {Link} from '#/Link.tsx';
import {HOVER_INTENT_MS, LinkProvider} from '#/LinkProvider.tsx';
import {
  computePointAlong,
  emulateTouchScreen,
  hoverMouse,
  moveMouse,
  pressMouse,
  releaseMouse,
  tapFinger
} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

/** A corner of the page with no link under it. */
const AWAY = {x: 0, y: 0};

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

test('a pointer passing over a link readies nothing, and one resting on it readies its page once', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const preload = vi.fn();
  const screen = await render(
    <LinkProvider navigate={vi.fn()} preload={preload}>
      <Link href="/notebooks">Your notebooks</Link>
    </LinkProvider>
  );
  const over = computePointAlong(screen.getByRole('link', {name: 'Your notebooks'}).element(), 1 / 2);

  await moveMouse(over);
  vi.advanceTimersByTime(HOVER_INTENT_MS - 1);
  await moveMouse(AWAY);
  vi.advanceTimersByTime(HOVER_INTENT_MS);
  expect(preload).not.toHaveBeenCalled();

  await moveMouse(over);
  vi.advanceTimersByTime(HOVER_INTENT_MS);
  expect(preload.mock.calls).toEqual([['/notebooks']]);
  vi.advanceTimersByTime(HOVER_INTENT_MS);
  expect(preload).toHaveBeenCalledOnce();
});

test('keyboard focus and a finger pressing a link ready its page at once', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const preload = vi.fn();
  const screen = await render(
    <LinkProvider navigate={vi.fn()} preload={preload}>
      <Link href="/notebooks">Your notebooks</Link>
      <ButtonLink href="/new">New notebook</ButtonLink>
    </LinkProvider>
  );

  await userEvent.keyboard('{Tab}{Tab}');
  expect(preload.mock.calls).toEqual([['/notebooks'], ['/new']]);

  preload.mockClear();
  await tapFinger(screen.getByRole('link', {name: 'New notebook'}).element());
  expect(preload.mock.calls).toEqual([['/new']]);
});

test('a link with nothing to ready its page still follows the router', async () => {
  const navigate = vi.fn();
  const screen = await render(
    <>
      <Link href="/alone">Alone</Link>
      <LinkProvider navigate={navigate}>
        <Link href="/notebooks">Your notebooks</Link>
      </LinkProvider>
    </>
  );
  await hoverMouse(screen.getByRole('link', {name: 'Alone'}).element());
  await hoverMouse(screen.getByRole('link', {name: 'Your notebooks'}).element());
  await screen.getByRole('link', {name: 'Your notebooks'}).click();
  expect(navigate).toHaveBeenCalledWith('/notebooks', undefined);
});

test('a disabled link, or one that leaves the app, readies nothing', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const preload = vi.fn();
  const screen = await render(
    <LinkProvider navigate={vi.fn()} preload={preload}>
      <Link href="/notebooks" isDisabled>
        Your notebooks
      </Link>
      <Link href="https://example.com/notes">Elsewhere</Link>
      <ButtonLink href="//example.com/notes">Elsewhere too</ButtonLink>
    </LinkProvider>
  );
  for (const name of ['Your notebooks', 'Elsewhere', 'Elsewhere too']) {
    const link = screen.getByRole('link', {name});
    await hoverMouse(link.element());
    vi.advanceTimersByTime(HOVER_INTENT_MS);
    // Let go away from the link, so the press starts but never follows the link out of the test's page.
    await pressMouse(computePointAlong(link.element(), 1 / 2));
    await releaseMouse(AWAY);
  }
  await userEvent.keyboard('{Tab}{Tab}');
  expect(preload).not.toHaveBeenCalled();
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
