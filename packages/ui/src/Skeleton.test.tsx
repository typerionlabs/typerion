import '#/index.css';
import axe from 'axe-core';
import {afterEach, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, userEvent} from 'vitest/browser';

import {Skeleton} from '#/Skeleton.tsx';

/*
 * Tests.
 */

afterEach(async () => {
  await cdp().send('Emulation.setEmulatedMedia', {features: []});
});

test('a pending line reserves the real text metrics without flashing or adding an announcement', async () => {
  const screen = await render(
    <main aria-label="Notebooks" aria-busy="true">
      <Skeleton fraction="half" motion="none" />
      <span>Notebook title</span>
    </main>
  );
  const region = screen.getByRole('main').element();
  const pending = region.querySelector('[aria-hidden]') as HTMLElement;
  const text = screen.getByText('Notebook title').element();
  const animation = pending.getAnimations()[0];
  animation?.pause();
  if (animation !== undefined) {
    animation.currentTime = 0;
  }
  expect(getComputedStyle(pending).opacity).toBe('0');
  expect(pending.getBoundingClientRect().height).toBeCloseTo(
    Number.parseFloat(getComputedStyle(text).lineHeight),
    1
  );
  expect(pending.getBoundingClientRect().width).toBeCloseTo(region.getBoundingClientRect().width / 2, 1);
  if (animation !== undefined) {
    animation.currentTime = 301;
  }
  expect(getComputedStyle(pending).opacity).toBe('1');
  expect(region.querySelector('[role="progressbar"], [role="status"]')).toBeNull();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test('reduced motion stops the pulse without removing reserved block and row geometry', async () => {
  await cdp().send('Emulation.setEmulatedMedia', {
    features: [{name: 'prefers-reduced-motion', value: 'reduce'}]
  });
  const screen = await render(
    <Skeleton shape="row">
      <Skeleton shape="block" width="icon" height="icon" />
      <Skeleton width="menu" />
    </Skeleton>
  );
  const row = screen.container.firstElementChild as HTMLElement;
  const block = row.firstElementChild as HTMLElement;
  expect(getComputedStyle(block, '::before').animationName).toBe('none');
  expect(getComputedStyle(row).display).toBe('flex');
  expect(block.getBoundingClientRect().width).toBe(16);
  expect(block.getBoundingClientRect().height).toBe(16);
});

test('pending rows exclude descendants from pointer targeting, focus and assistive technology', async () => {
  const screen = await render(
    <main>
      <button>Before</button>
      <Skeleton shape="row">
        <button>Unknown action</button>
      </Skeleton>
      <button>After</button>
    </main>
  );
  const pending = screen.container.querySelector('[aria-hidden]') as HTMLElement;
  expect(getComputedStyle(pending).pointerEvents).toBe('none');
  await screen.getByRole('button', {name: 'Before', exact: true}).click();
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('button', {name: 'After', exact: true})).toHaveFocus();
  expect(screen.getByRole('button', {name: 'Unknown action'}).query()).toBeNull();
});
