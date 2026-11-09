import axe from 'axe-core';
import {useRef, useState} from 'react';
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

test('a controlled menu uses its external anchor, selects with the keyboard and restores focus', async () => {
  const onAction = vi.fn();
  const onPressBehind = vi.fn();
  const screen = await render(<ControlledMenu onAction={onAction} onPressBehind={onPressBehind} />);
  const button = screen.getByRole('button', {name: 'Column options'});
  await button.click();
  await expect.element(screen.getByRole('menuitemradio', {name: 'Text'})).toHaveFocus();
  const popup = screen.getByRole('menu').element().parentElement!;
  expect((await axe.run(popup)).violations).toEqual([]);
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(screen.getByRole('menuitemradio', {name: 'Number'})).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(onAction).toHaveBeenCalledExactlyOnceWith('number');
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await expect.element(button).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect
    .element(screen.getByRole('menuitemradio', {name: 'Number'}))
    .toHaveAttribute('aria-checked', 'true');
  await expect
    .element(screen.getByRole('menuitemradio', {name: 'Text'}))
    .toHaveAttribute('aria-checked', 'false');
  await userEvent.keyboard('{Escape}');
  await expect.element(button).toHaveFocus();
  await button.click();
  await userEvent.click(screen.getByRole('button', {name: 'Behind the menu', includeHidden: true}), {
    force: true
  });
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await expect.element(button).toHaveFocus();
  expect(onPressBehind).not.toHaveBeenCalled();
  expect(onAction).toHaveBeenCalledOnce();
});

function ControlledMenu({
  onAction,
  onPressBehind
}: {
  onAction: (key: string) => void;
  onPressBehind: () => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [type, setType] = useState('text');
  return (
    <>
      <Button
        ref={trigger}
        onPress={() => {
          trigger.current?.focus({preventScroll: true});
          setIsOpen(true);
        }}
      >
        Column options
      </Button>
      <Button onPress={onPressBehind}>Behind the menu</Button>
      <Menu
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        triggerRef={trigger}
        placement="bottom start"
        autoFocus="first"
        aria-label="Column type"
        onClose={() => setIsOpen(false)}
        onAction={key => {
          const next = String(key);
          setType(next);
          onAction(next);
          setIsOpen(false);
        }}
      >
        <MenuSection title="Type" selectionMode="single" selectedKeys={[type]}>
          <MenuItem id="text">Text</MenuItem>
          <MenuItem id="number">Number</MenuItem>
        </MenuSection>
      </Menu>
    </>
  );
}
