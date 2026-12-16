import '#/index.css';
import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {LinkProvider} from '#/LinkProvider.tsx';
import {NewTabLink} from '#/NewTabLink.tsx';

/*
 * Tests.
 */

test('new-tab links announce the new context and isolate it from the opener', async () => {
  const screen = await render(
    <NewTabLink href="https://example.com" rel="nofollow">
      Guide
    </NewTabLink>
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

test('a hidden arrow keeps the new tab and the spoken hint', async () => {
  const screen = await render(
    <NewTabLink href="https://example.com" arrow="hidden">
      example.com
    </NewTabLink>
  );
  const anchor = screen.getByRole('link', {name: 'example.com (opens in a new tab)'});
  await expect.element(anchor).toHaveAttribute('target', '_blank');
  expect(anchor.element().querySelector('svg')).toBeNull();
});

test.each(['label', 'labelledby'] as const)('new-tab hints preserve custom names from %s', async naming => {
  const screen = await render(
    <>
      <span id="agent-guide">Agent guide</span>
      <NewTabLink
        href="https://example.com"
        aria-label={naming === 'label' ? 'Agent guide' : undefined}
        aria-labelledby={naming === 'labelledby' ? 'agent-guide' : undefined}
      >
        Guide
      </NewTabLink>
    </>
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
      <NewTabLink href="https://example.com">Guide</NewTabLink>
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
      <NewTabLink href="https://example.com">Guide</NewTabLink>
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
