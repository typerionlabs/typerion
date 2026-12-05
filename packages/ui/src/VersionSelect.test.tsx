import '#/index.css';
import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {VersionFixture} from '#/VersionSelect.fixture.tsx';

/*
 * Tests.
 */

test('one press focuses the pinned row, immediately paints pending, and replaces it without moving the menu', async () => {
  const props = {versions: undefined, error: undefined, onIntent: vi.fn(), onChange: vi.fn()};
  const screen = await render(<VersionFixture {...props} />);
  const trigger = screen.getByRole('button', {name: 'Versions of three, 1.0.0'});
  const triggerBox = trigger.element().getBoundingClientRect().toJSON();
  trigger.element().focus();
  expect(props.onIntent).not.toHaveBeenCalled();
  await userEvent.keyboard('{Enter}');
  const pinned = page.getByRole('menuitem', {name: '1.0.0, pinned'});
  await expect.element(pinned).toHaveFocus();
  const menu = page.getByRole('menu', {name: 'Versions of three, 1.0.0'});
  const surface = menu.element().parentElement!;
  const before = surface.getBoundingClientRect().toJSON();
  const pinnedBox = pinned.element().getBoundingClientRect().toJSON();
  const spinner = surface.querySelector('svg')!;
  expect(getComputedStyle(spinner).opacity).toBe('1');
  expect(trigger.element().querySelector('[data-button-progress]')).toBeNull();
  expect(trigger.element().getBoundingClientRect().toJSON()).toEqual(triggerBox);
  await expect.element(trigger).toHaveAttribute('aria-expanded', 'true');
  await screen.rerender(<VersionFixture {...props} versions={['2.0.0', '1.0.0', '0.9.0']} />);
  expect(surface.getBoundingClientRect().toJSON()).toEqual(before);
  expect(pinned.element().getBoundingClientRect().toJSON()).toEqual(pinnedBox);
  await userEvent.keyboard('{ArrowDown}{Enter}');
  expect(props.onChange).toHaveBeenCalledExactlyOnceWith('2.0.0');
  await expect.element(menu).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await expect.element(pinned).toHaveFocus();
  expect(pinned.element().matches('[data-focus-visible]')).toBe(false);
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
});

test('a failed listing keeps the pin, offers Retry in the same viewport, and a long list supports typeahead and scrolling', async () => {
  const props = {
    versions: undefined,
    error: 'Could not list versions.',
    onIntent: vi.fn(),
    onChange: vi.fn()
  };
  const screen = await render(<VersionFixture {...props} />);
  await screen.getByRole('button', {name: 'Versions of three, 1.0.0'}).click();
  await expect.element(page.getByRole('alert')).toHaveTextContent('Could not list versions.');
  const menu = page.getByRole('menu');
  const before = menu.element().parentElement!.getBoundingClientRect().toJSON();
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(page.getByRole('menuitem', {name: 'Retry'})).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(props.onIntent).toHaveBeenLastCalledWith('press');
  await expect.element(page.getByRole('menuitem', {name: '1.0.0, pinned'})).toHaveFocus();
  const versions = Array.from({length: 600}, (_, index) => `${600 - index}.0.0`);
  await screen.rerender(<VersionFixture {...props} error={undefined} versions={versions} />);
  expect(menu.element().parentElement!.getBoundingClientRect().toJSON()).toEqual(before);
  expect(menu.element().scrollHeight).toBeGreaterThan(menu.element().clientHeight);
  expect(getComputedStyle(menu.element()).overscrollBehaviorY).toBe('contain');
  page.getByRole('menuitem', {name: '1.0.0, pinned'}).element().focus();
  await userEvent.keyboard('42.');
  await expect.element(page.getByRole('menuitem', {name: '42.0.0', exact: true})).toHaveFocus();
  expect((await axe.run(document.body)).violations).toEqual([]);
  await userEvent.keyboard('{Escape}');
});

test('a passing pointer is ignored and a hover dwell fetches silently', async () => {
  const props = {versions: undefined, error: undefined, onIntent: vi.fn(), onChange: vi.fn()};
  const screen = await render(<p>Used in scene</p>);
  await userEvent.hover(screen.getByText('Used in scene'));
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  await screen.rerender(<VersionFixture {...props} />);
  const trigger = screen.getByRole('button', {name: 'Versions of three, 1.0.0'});
  await userEvent.hover(trigger);
  await expect.element(trigger).toHaveAttribute('data-hovered');
  await vi.advanceTimersByTimeAsync(100);
  await userEvent.hover(screen.getByText('Used in scene'));
  await expect.element(trigger).not.toHaveAttribute('data-hovered');
  await vi.advanceTimersByTimeAsync(200);
  expect(props.onIntent).not.toHaveBeenCalled();
  await userEvent.hover(trigger);
  await expect.element(trigger).toHaveAttribute('data-hovered');
  await vi.advanceTimersByTimeAsync(200);
  expect(props.onIntent).toHaveBeenCalledExactlyOnceWith('hover');
  await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
});

test('an applying pin keeps its trailing icon box, is busy, and cannot reopen until settled', async () => {
  const props = {
    versions: ['2.0.0', '1.0.0'],
    error: undefined,
    onIntent: vi.fn(),
    onChange: vi.fn()
  };
  const screen = await render(<VersionFixture {...props} />);
  const trigger = screen.getByRole('button', {name: 'Versions of three, 1.0.0'});
  const before = trigger.element().getBoundingClientRect().toJSON();
  const iconBox = trigger.element().querySelector('svg')!.getBoundingClientRect().toJSON();
  await screen.rerender(<VersionFixture {...props} isPending />);
  await expect.element(trigger).toHaveAttribute('aria-busy', 'true');
  expect(trigger.element().getBoundingClientRect().toJSON()).toEqual(before);
  expect(trigger.element().querySelector('svg')!.getBoundingClientRect().toJSON()).toEqual(iconBox);
  const spinner = trigger.element().querySelector('[data-button-progress]')!;
  expect(getComputedStyle(spinner).opacity).toBe('1');
  trigger.element().focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  expect(props.onIntent).not.toHaveBeenCalled();
  expect((await axe.run(document.body)).violations).toEqual([]);
  await screen.rerender(<VersionFixture {...props} />);
  await expect.element(trigger).not.toHaveAttribute('aria-busy', 'true');
  await trigger.click();
  await expect.element(page.getByRole('menuitem', {name: '1.0.0, pinned'})).toHaveFocus();
});
