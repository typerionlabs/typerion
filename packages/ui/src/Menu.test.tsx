import '#/index.css';
import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {settingsGlyph} from '#/deferredGlyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import type {MenuItemProps} from '#/Menu.tsx';

/*
 * Constants.
 */

/** A label with no break in it, as a username or an address can be. */
const UNBROKEN_LABEL = 'milo-whose-handle-runs-on-without-a-single-space-to-break-at';

const PHONE_WIDTH_PX = 320;

const PHONE_HEIGHT_PX = 640;

/** `sizes.popover`'s gutter, one on each side of the screen. */
const GUTTER_PX = 16;

/*
 * Tests.
 */

test('a menu opens from the keyboard, moves with the arrows and closes back to its button', async () => {
  const onAction = vi.fn();
  const screen = await render(
    <MenuTrigger>
      <Button>Cell</Button>
      <Menu onAction={onAction}>
        <MenuItem id="duplicate">Duplicate</MenuItem>
        <MenuItem id="delete" tone="danger">
          Delete
        </MenuItem>
      </Menu>
    </MenuTrigger>
  );
  const button = screen.getByRole('button', {name: 'Cell'});

  await userEvent.keyboard('{Tab}');
  await userEvent.keyboard('{Enter}');
  await expect.element(screen.getByRole('menuitem', {name: 'Duplicate'})).toHaveFocus();
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(screen.getByRole('menuitem', {name: 'Delete'})).toHaveFocus();
  await userEvent.keyboard('{Escape}');

  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await expect.element(button).toHaveFocus();
  expect(getComputedStyle(button.element()).outlineStyle).toBe('solid');
  await userEvent.keyboard('{Enter}');
  await expect.element(screen.getByRole('menuitem', {name: 'Duplicate'})).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect.element(button).toHaveFocus();
  expect(getComputedStyle(button.element()).outlineStyle).toBe('solid');
  expect(onAction.mock.calls.map(([key]) => key)).toEqual(['duplicate']);
});

test('a menu opens from an icon button, whose tooltip wraps it', async () => {
  const screen = await render(
    <MenuTrigger>
      <IconButton glyph={settingsGlyph} label="Settings" />
      <Menu>
        <MenuItem>Theme</MenuItem>
      </Menu>
    </MenuTrigger>
  );

  await screen.getByRole('button', {name: 'Settings'}).click();

  await expect.element(screen.getByRole('menuitem', {name: 'Theme'})).toBeVisible();
});

test('a mouse-selected menu item returns focus without a trigger ring or active background', async () => {
  const screen = await render(
    <MenuTrigger>
      <IconButton glyph={settingsGlyph} label="Settings" />
      <Menu>
        <MenuItem>Copy link</MenuItem>
      </Menu>
    </MenuTrigger>
  );
  const trigger = screen.getByRole('button', {name: 'Settings'});
  await userEvent.unhover(trigger);
  const resting = getComputedStyle(trigger.element()).backgroundImage;
  await trigger.click();
  await screen.getByRole('menuitem', {name: 'Copy link'}).click();
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  await userEvent.unhover(trigger);
  expect(trigger.element().hasAttribute('data-focus-visible')).toBe(false);
  expect(getComputedStyle(trigger.element()).outlineStyle).toBe('none');
  expect(getComputedStyle(trigger.element()).backgroundImage).toBe(resting);
});

test.each(['wraps', 'truncates'] as const)(
  'at phone width a menu whose label %s stays inside the screen, less its gutters',
  async labelOverflow => {
    await emulatePhoneWidth();
    const screen = await render(<LongLabelMenu labelOverflow={labelOverflow} />);

    await screen.getByRole('button', {name: 'Account'}).click();
    const box = screen.getByRole('menu').element().closest('[data-trigger]')?.getBoundingClientRect();

    expect(box?.width).toBeLessThanOrEqual(PHONE_WIDTH_PX - 2 * GUTTER_PX);
    expect(box?.left).toBeGreaterThanOrEqual(0);
    expect(box?.right).toBeLessThanOrEqual(PHONE_WIDTH_PX);
    expect((await axe.run(screen.container.ownerDocument.body)).violations).toEqual([]);
  }
);

test("a truncating item's label stays on one line and ends in an ellipsis", async () => {
  await emulatePhoneWidth();
  const screen = await render(<LongLabelMenu labelOverflow="truncates" />);

  await screen.getByRole('button', {name: 'Account'}).click();
  const item = screen.getByRole('menuitem', {name: UNBROKEN_LABEL}).element();
  const shortItem = screen.getByRole('menuitem', {name: 'Sign out'}).element();
  const label = item.firstElementChild;

  expect(item.getBoundingClientRect().height).toBe(shortItem.getBoundingClientRect().height);
  expect(label === null ? undefined : getComputedStyle(label).textOverflow).toBe('ellipsis');
  expect(label === null ? 0 : label.scrollWidth).toBeGreaterThan(label?.clientWidth ?? 0);
});

test('a wrapping item shows its whole label, over as many lines as it needs', async () => {
  await emulatePhoneWidth();
  const screen = await render(<LongLabelMenu labelOverflow="wraps" />);

  await screen.getByRole('button', {name: 'Account'}).click();
  const item = screen.getByRole('menuitem', {name: UNBROKEN_LABEL}).element();
  const shortItem = screen.getByRole('menuitem', {name: 'Sign out'}).element();
  const label = item.firstElementChild;

  expect(item.getBoundingClientRect().height).toBeGreaterThan(shortItem.getBoundingClientRect().height);
  expect(label === null ? 1 : label.scrollWidth).toBeLessThanOrEqual(label?.clientWidth ?? 0);
});

/*
 * Helpers.
 */

/** @sideEffect Narrows the test page to a phone's width until the test ends. */
async function emulatePhoneWidth(): Promise<void> {
  const {innerWidth, innerHeight} = window;
  await page.viewport(PHONE_WIDTH_PX, PHONE_HEIGHT_PX);
  onTestFinished(async () => {
    await page.viewport(innerWidth, innerHeight);
  });
}

function LongLabelMenu({labelOverflow}: Pick<MenuItemProps<object>, 'labelOverflow'>) {
  return (
    <MenuTrigger>
      <Button>Account</Button>
      <Menu>
        <MenuItem labelOverflow={labelOverflow}>{UNBROKEN_LABEL}</MenuItem>
        <MenuItem>Sign out</MenuItem>
      </Menu>
    </MenuTrigger>
  );
}
