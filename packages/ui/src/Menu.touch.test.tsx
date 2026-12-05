import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import {tapFinger} from '#/pointer.fixture.ts';

/*
 * Tests.
 */

test('a first touch and an outside hold never give a menu item a keyboard ring', async () => {
  const screen = await render(
    <MenuTrigger>
      <Button>Notebook</Button>
      <Menu>
        <MenuItem>View published</MenuItem>
        <MenuItem>Delete…</MenuItem>
      </Menu>
    </MenuTrigger>
  );
  await tapFinger(screen.getByRole('button', {name: 'Notebook'}).element());
  await expect.element(screen.getByRole('menu')).toBeVisible();
  const samples: {hasRing: boolean; hasAriaFocus: boolean} = {hasRing: false, hasAriaFocus: false};
  const sample = (): void => {
    const items = [...document.querySelectorAll('[role="menuitem"]')];
    samples.hasRing ||= items.some(item => getComputedStyle(item).outlineStyle !== 'none');
    samples.hasAriaFocus ||= items.some(item => item.hasAttribute('data-focus-visible'));
  };
  sample();
  const observer = new MutationObserver(sample);
  observer.observe(document.body, {attributes: true, subtree: true, childList: true});
  const frame = window.frameElement?.getBoundingClientRect();
  const point = {x: (frame?.right ?? innerWidth) - 10, y: (frame?.bottom ?? innerHeight) - 10};
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [point]});
  try {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    sample();
  } finally {
    await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    observer.disconnect();
  }
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  expect(samples).toEqual({hasRing: false, hasAriaFocus: false});
});

test('an early touch keeps pointer modality when hydration replays the menu trigger', async () => {
  const server = renderOnServer(
    <MenuTrigger>
      <Button>Notebook</Button>
      <Menu>
        <MenuItem>View published</MenuItem>
      </Menu>
    </MenuTrigger>
  );
  await tapFinger(queryServerElement<HTMLButtonElement>(server.container, 'button'));
  await server.hydrate();
  await expect.element(page.getByRole('menu')).toBeVisible();
  const item = page.getByRole('menuitem', {name: 'View published'}).element();
  expect(item.hasAttribute('data-focus-visible')).toBe(false);
  expect(getComputedStyle(item).outlineStyle).toBe('none');
  await tapFinger(item);
  await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  const trigger = page.getByRole('button', {name: 'Notebook'});
  await expect.element(trigger).toHaveFocus();
  expect(trigger.element().hasAttribute('data-focus-visible')).toBe(false);
  expect(getComputedStyle(trigger.element()).outlineStyle).toBe('none');
});
