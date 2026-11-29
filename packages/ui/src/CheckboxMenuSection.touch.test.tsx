import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {Button} from '#/Button.tsx';
import {CheckboxMenuSection} from '#/CheckboxMenuSection.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import {tapFinger} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test('touch toggles keep their menu open and retain independent choices', async () => {
  const screen = await render(
    <MenuTrigger>
      <Button>Show</Button>
      <Menu>
        <CheckboxMenuSection title="Show" defaultSelectedKeys={['output']}>
          <MenuItem id="code">Code</MenuItem>
          <MenuItem id="output">Output</MenuItem>
        </CheckboxMenuSection>
      </Menu>
    </MenuTrigger>
  );
  await tapFinger(screen.getByRole('button', {name: 'Show'}).element());
  const code = screen.getByRole('menuitemcheckbox', {name: 'Code'});
  const output = screen.getByRole('menuitemcheckbox', {name: 'Output'});
  expect(code.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await tapFinger(code.element());
  await expect.element(code).toHaveAttribute('aria-checked', 'true');
  await expect.element(output).toHaveAttribute('aria-checked', 'true');
  await tapFinger(output.element());
  await expect.element(output).toHaveAttribute('aria-checked', 'false');
  await expect.element(code).toHaveAttribute('aria-checked', 'true');
});
