import '#/index.css';
import axe from 'axe-core';
import {useRef, useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import {RadioMenuSection} from '#/RadioMenuSection.tsx';

/*
 * Tests.
 */

test("a choice section's chosen row alone ends in a check", async () => {
  const screen = await render(
    <MenuTrigger defaultOpen>
      <Button>Show</Button>
      <Menu>
        <RadioMenuSection defaultSelectedKeys={['code']}>
          <MenuItem id="code">Code</MenuItem>
          <MenuItem id="output">Output</MenuItem>
        </RadioMenuSection>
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

/*
 * Helpers.
 */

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
        }}
      >
        <RadioMenuSection title="Type" selectedKeys={[type]}>
          <MenuItem id="text">Text</MenuItem>
          <MenuItem id="number">Number</MenuItem>
        </RadioMenuSection>
      </Menu>
    </>
  );
}
