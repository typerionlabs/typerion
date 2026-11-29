import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {CheckboxMenuSection} from '#/CheckboxMenuSection.tsx';
import {Menu, MenuItem, MenuSection, MenuTrigger} from '#/Menu.tsx';

/*
 * Tests.
 */

test('independent toggles keep the menu open without changing another section', async () => {
  const screen = await render(<Choices />);
  const trigger = screen.getByRole('button', {name: 'Show'});
  await trigger.click();
  const code = screen.getByRole('menuitemcheckbox', {name: 'Code'});
  const output = screen.getByRole('menuitemcheckbox', {name: 'Output'});
  const preview = screen.getByRole('menuitemcheckbox', {name: 'Use as preview'});
  await expect.element(code).toHaveAttribute('aria-checked', 'false');
  await expect.element(output).toHaveAttribute('aria-checked', 'true');
  await code.click();
  await expect.element(code).toHaveAttribute('aria-checked', 'true');
  await expect.element(output).toHaveAttribute('aria-checked', 'true');
  await expect.element(preview).toHaveAttribute('aria-checked', 'false');
  await userEvent.keyboard('{ArrowDown}{Enter}');
  await expect.element(output).toHaveAttribute('aria-checked', 'false');
  await expect.element(code).toHaveAttribute('aria-checked', 'true');
  await expect
    .element(screen.getByRole('menuitemcheckbox', {name: 'Notes'}))
    .toHaveAttribute('aria-disabled', 'true');
  expect((await axe.run(document.body, {rules: {region: {enabled: false}}})).violations).toEqual([]);
  await screen.getByRole('menuitem', {name: 'Done'}).click();
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
});

/*
 * Helpers.
 */

function Choices() {
  const [keys, setKeys] = useState<Set<string | number> | 'all'>(new Set(['output']));
  return (
    <MenuTrigger>
      <Button>Show</Button>
      <Menu>
        <CheckboxMenuSection title="In read mode" selectedKeys={keys} onSelectionChange={setKeys}>
          <MenuItem id="code">Code</MenuItem>
          <MenuItem id="output">Output</MenuItem>
          <MenuItem id="notes" isDisabled>
            Notes
          </MenuItem>
        </CheckboxMenuSection>
        <CheckboxMenuSection aria-label="Notebook preview" defaultSelectedKeys={[]}>
          <MenuItem id="preview">Use as preview</MenuItem>
        </CheckboxMenuSection>
        <MenuSection aria-label="Actions">
          <MenuItem id="done">Done</MenuItem>
        </MenuSection>
      </Menu>
    </MenuTrigger>
  );
}
