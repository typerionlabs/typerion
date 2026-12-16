import '#/index.css';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ButtonLink} from '#/ButtonLink.tsx';
import {Link} from '#/Link.tsx';
import {HOVER_INTENT_MS, LinkProvider} from '#/LinkProvider.tsx';
import {PageOriginProvider} from '#/newTab.tsx';
import {NewTabLink} from '#/NewTabLink.tsx';
import {
  computePointAlong,
  hoverMouse,
  moveMouse,
  pressMouse,
  releaseMouse,
  tapFinger
} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

/** A corner of the page with no link under it. */
const AWAY = {x: 0, y: 0};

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
  for (const name of [
    'Your notebooks',
    'Elsewhere (opens in a new tab)',
    'Elsewhere too (opens in a new tab)'
  ]) {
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

test('a link to another origin opens in a new tab with its hint, and others stay in this tab', async () => {
  const screen = await render(
    <PageOriginProvider origin="https://app.example">
      <LinkProvider navigate={vi.fn()}>
        <Link href="https://guide.example/connect" aria-label="Setup">
          Guide
        </Link>
        <Link href="/notebooks">Notebooks</Link>
        <Link href="https://app.example/about">About</Link>
        <Link href="mailto:milo@example.com">Write</Link>
        <NewTabLink href="https://other.example/">Elsewhere</NewTabLink>
      </LinkProvider>
    </PageOriginProvider>
  );
  const guide = screen.getByRole('link', {name: 'Setup (opens in a new tab)'});
  await expect.element(guide).toHaveAttribute('target', '_blank');
  await expect.element(guide).toHaveAttribute('rel', 'noopener');
  for (const name of ['Notebooks', 'About', 'Write']) {
    const link = screen.getByRole('link', {name, exact: true});
    await expect.element(link).not.toHaveAttribute('target');
    expect(link.element().querySelector('svg')).toBeNull();
  }
  await expect
    .element(screen.getByRole('link', {name: 'Elsewhere (opens in a new tab)'}))
    .toHaveAttribute('target', '_blank');
});

test('a button link follows the same new tab rule, and a set target gets the arrow and hint too', async () => {
  const screen = await render(
    <PageOriginProvider origin="https://app.example">
      <LinkProvider navigate={vi.fn()}>
        <ButtonLink href="https://guide.example/connect">Settings</ButtonLink>
        <ButtonLink href="/notebooks">Notebooks</ButtonLink>
        <ButtonLink href="/deps/a" target="_blank" aria-label="Open a">
          Open
        </ButtonLink>
      </LinkProvider>
    </PageOriginProvider>
  );
  const settings = screen.getByRole('link', {name: 'Settings (opens in a new tab)'});
  await expect.element(settings).toHaveAttribute('target', '_blank');
  await expect.element(settings).toHaveAttribute('rel', 'noopener');
  expect(settings.element().querySelector('svg')).not.toBeNull();
  const notebooks = screen.getByRole('link', {name: 'Notebooks', exact: true});
  await expect.element(notebooks).not.toHaveAttribute('target');
  expect(notebooks.element().querySelector('svg')).toBeNull();
  const open = screen.getByRole('link', {name: 'Open a (opens in a new tab)'});
  expect(open.element().querySelector('svg')).not.toBeNull();
});

test('disabled links and secondary-button clicks never prepare a destination', async () => {
  const prepareHref = vi.fn(href => href);
  const screen = await render(
    <LinkProvider navigate={vi.fn()} prepareHref={prepareHref}>
      <Link href="https://example.com" isDisabled>
        Disabled
      </Link>
      <ButtonLink href="https://example.com">Guide</ButtonLink>
    </LinkProvider>
  );
  screen
    .getByRole('link', {name: 'Disabled (opens in a new tab)'})
    .element()
    .dispatchEvent(new MouseEvent('click', {bubbles: true}));
  screen
    .getByRole('link', {name: 'Guide (opens in a new tab)'})
    .element()
    .dispatchEvent(new MouseEvent('auxclick', {button: 2, bubbles: true}));
  expect(prepareHref).not.toHaveBeenCalled();
});
