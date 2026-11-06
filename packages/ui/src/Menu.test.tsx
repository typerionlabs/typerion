import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {settingsGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {Menu, MenuItem, MenuSection, MenuTrigger} from '#/Menu.tsx';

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
  expect(onAction).not.toHaveBeenCalled();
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

test("a choice section's chosen row alone ends in a check", async () => {
  const screen = await render(
    <MenuTrigger defaultOpen>
      <Button>Show</Button>
      <Menu>
        <MenuSection selectionMode="single" defaultSelectedKeys={['code']}>
          <MenuItem id="code">Code</MenuItem>
          <MenuItem id="output">Output</MenuItem>
        </MenuSection>
      </Menu>
    </MenuTrigger>
  );
  const code = screen.getByRole('menuitemradio', {name: 'Code'});
  const output = screen.getByRole('menuitemradio', {name: 'Output'});

  expect(code.element().querySelector('svg')).not.toBeNull();
  expect(output.element().querySelector('svg')).toBeNull();
});
