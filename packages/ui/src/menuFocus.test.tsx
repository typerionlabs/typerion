import {useState} from 'react';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {createLazyPart, useNeededPart} from '#/lazyPart.ts';
import type {LazyPart} from '#/lazyPart.ts';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import {pressMouse, releaseMouse} from '#/pointer.fixture.ts';

/*
 * Types.
 */

type FocusSample = {isNativeVisible: boolean; isAriaVisible: boolean; hasRing: boolean};

/*
 * Tests.
 */

test('the first mouse press opens a held lazy menu without ringing any item, even while dismissing', async () => {
  const ready = createGate();
  const part = createLazyPart(async () => {
    await ready.promise;
    return MenuContent;
  });
  const screen = await render(<DeferredMenu part={part} />);
  const samples = recordItemFocus();
  await screen.getByRole('button', {name: 'Notebook'}).click();
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  ready.resolve();
  await expect.element(screen.getByRole('menu')).toBeVisible();
  const outside = {x: window.innerWidth - 10, y: window.innerHeight - 10};
  await pressMouse(outside);
  try {
    // Containment runs on the next frame, before a held outside press is released.
    await expect.element(screen.getByRole('menuitem', {name: 'View published'})).toHaveFocus();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(samples.read().some(sample => sample.isAriaVisible || sample.hasRing)).toBe(false);
  } finally {
    await releaseMouse(outside);
  }
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  expect(samples.read().some(sample => sample.isAriaVisible || sample.hasRing)).toBe(false);
});

test.each(['{Enter}', ' ', '{ArrowDown}', '{ArrowUp}'])(
  'a lazy menu opened with %s keeps its item ring and Escape returns a ring to its trigger',
  async key => {
    const ready = createGate();
    const part = createLazyPart(async () => {
      await ready.promise;
      return MenuContent;
    });
    const screen = await render(<DeferredMenu part={part} />);
    const button = screen.getByRole('button', {name: 'Notebook'});
    await userEvent.keyboard('{Tab}');
    await expect.element(button).toHaveFocus();
    await userEvent.keyboard(key);
    ready.resolve();
    const item = screen.getByRole('menuitem', {name: key === '{ArrowUp}' ? 'Delete…' : 'View published'});
    await expect.element(item).toHaveFocus();
    await expect.element(item).toHaveAttribute('data-focus-visible');
    expect(getComputedStyle(item.element()).outlineStyle).toBe('solid');
    await userEvent.keyboard('{Escape}');
    await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
    await expect.element(button).toHaveFocus();
    expect(getComputedStyle(button.element()).outlineStyle).toBe('solid');
  }
);

/*
 * Helpers.
 */

function DeferredMenu({part}: {part: LazyPart<typeof MenuContent>}) {
  const [isOpen, setIsOpen] = useState(false);
  const {loaded: Content} = useNeededPart(part, isOpen);
  return (
    <MenuTrigger isOpen={isOpen} onOpenChange={setIsOpen}>
      <Button>Notebook</Button>
      {Content === undefined ? undefined : <Content />}
    </MenuTrigger>
  );
}

function MenuContent() {
  return (
    <Menu>
      <MenuItem>View published</MenuItem>
      <MenuItem>Delete…</MenuItem>
    </Menu>
  );
}

/** @sideEffect Samples item focus at every paint and focus/attribute change until teardown. */
function recordItemFocus(): {read: () => readonly FocusSample[]} {
  const state: {samples: readonly FocusSample[]; frame: number} = {samples: [], frame: 0};
  const sample = (): void => {
    state.samples = state.samples.concat(
      [...document.querySelectorAll('[role="menuitem"]')].map(item => ({
        isNativeVisible: item.matches(':focus-visible'),
        isAriaVisible: item.hasAttribute('data-focus-visible'),
        hasRing: getComputedStyle(item).outlineStyle !== 'none'
      }))
    );
  };
  const frame = (): void => {
    sample();
    state.frame = requestAnimationFrame(frame);
  };
  const observer = new MutationObserver(sample);
  observer.observe(document.body, {subtree: true, attributes: true, childList: true});
  document.addEventListener('focusin', sample);
  state.frame = requestAnimationFrame(frame);
  onTestFinished(() => {
    observer.disconnect();
    document.removeEventListener('focusin', sample);
    cancelAnimationFrame(state.frame);
  });
  return {read: () => state.samples};
}

/** A held load using the workspace's ES2022 promise contract. */
function createGate(): {promise: Promise<void>; resolve: () => void} {
  const gate: {resolve: () => void} = {resolve: () => undefined};
  const promise = new Promise<void>(resolve => {
    gate.resolve = resolve;
  });
  return {promise, resolve: () => gate.resolve()};
}
