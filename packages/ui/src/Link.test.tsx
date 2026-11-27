import '#/index.css';
import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ButtonLink} from '#/ButtonLink.tsx';
import {Link} from '#/Link.tsx';
import {HOVER_INTENT_MS, LinkProvider} from '#/LinkProvider.tsx';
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

test('new-tab links announce the new context and isolate it from the opener', async () => {
  const screen = await render(
    <Link href="https://example.com" isNewTab rel="nofollow">
      Guide
    </Link>
  );
  const anchor = screen.getByRole('link', {name: 'Guide (opens in a new tab)'});
  await expect.element(anchor).toHaveAttribute('target', '_blank');
  await expect.element(anchor).toHaveAttribute('rel', 'nofollow noopener');
  expect((await axe.run(anchor.element())).violations).toEqual([]);
  const bounds = anchor.element().getBoundingClientRect();
  const glyph = anchor.element().querySelector('svg')!.getBoundingClientRect();
  expect(glyph.top).toBeLessThan(bounds.bottom);
  expect(glyph.left).toBeGreaterThan(bounds.left);
});

test('the provider chooses new tabs by destination with the existing accessible hint', async () => {
  const screen = await render(
    <LinkProvider navigate={vi.fn()} shouldOpenInNewTab={href => href.startsWith('https://guide.example/')}>
      <Link href="https://guide.example/connect" aria-label="Setup">
        Guide
      </Link>
      <Link href="/notebooks">Notebooks</Link>
      <Link href="https://other.example/" isNewTab>
        Elsewhere
      </Link>
    </LinkProvider>
  );
  const guide = screen.getByRole('link', {name: 'Setup (opens in a new tab)'});
  await expect.element(guide).toHaveAttribute('target', '_blank');
  await expect.element(guide).toHaveAttribute('rel', 'noopener');
  await expect
    .element(screen.getByRole('link', {name: 'Notebooks', exact: true}))
    .not.toHaveAttribute('target');
  await expect
    .element(screen.getByRole('link', {name: 'Elsewhere (opens in a new tab)'}))
    .toHaveAttribute('target', '_blank');
});

test('new-tab hints preserve custom accessible names', async () => {
  const screen = await render(
    <Link href="https://example.com" isNewTab aria-label="Agent guide">
      Guide
    </Link>
  );
  await expect.element(screen.getByRole('link', {name: 'Agent guide (opens in a new tab)'})).toBeVisible();
});

test.each([
  {type: 'click', button: 0},
  {type: 'click', button: 0, metaKey: true},
  {type: 'click', button: 0, ctrlKey: true},
  {type: 'click', button: 0, shiftKey: true},
  {type: 'auxclick', button: 1}
])('activation prepares the native destination only during $type with $button', async init => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const screen = await render(
    <LinkProvider navigate={vi.fn()} prepareHref={href => `${href}#theme=dark`}>
      <Link href="https://example.com" isNewTab>
        Guide
      </Link>
    </LinkProvider>
  );
  const anchor = screen.getByRole('link', {name: 'Guide (opens in a new tab)'}).element();
  expect(anchor.getAttribute('href')).toBe('https://example.com');
  const destination = vi.fn();
  anchor.addEventListener(
    init.type,
    event => {
      destination(anchor.getAttribute('href'));
      event.preventDefault();
    },
    {once: true}
  );
  anchor.dispatchEvent(new MouseEvent(init.type, {...init, bubbles: true, cancelable: true}));
  expect(destination).toHaveBeenCalledWith('https://example.com#theme=dark');
  vi.runAllTimers();
  expect(anchor.getAttribute('href')).toBe('https://example.com');
});

test('Enter prepares a new-tab link, but focusing or copying it does not', async () => {
  const prepareHref = vi.fn(href => `${href}#theme=dark`);
  const screen = await render(
    <LinkProvider navigate={vi.fn()} prepareHref={prepareHref}>
      <Link href="https://example.com" isNewTab>
        Guide
      </Link>
    </LinkProvider>
  );
  const anchor = screen.getByRole('link', {name: 'Guide (opens in a new tab)'}).element();
  anchor.addEventListener('click', event => event.preventDefault());
  await userEvent.keyboard('{Tab}');
  expect(prepareHref).not.toHaveBeenCalled();
  anchor.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true}));
  expect(anchor.getAttribute('href')).toBe('https://example.com');
  await userEvent.keyboard('{Enter}');
  expect(prepareHref).toHaveBeenCalledWith('https://example.com');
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
    .getByRole('link', {name: 'Disabled'})
    .element()
    .dispatchEvent(new MouseEvent('click', {bubbles: true}));
  screen
    .getByRole('link', {name: 'Guide'})
    .element()
    .dispatchEvent(new MouseEvent('auxclick', {button: 2, bubbles: true}));
  expect(prepareHref).not.toHaveBeenCalled();
});
