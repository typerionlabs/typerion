import '#/index.css';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {Button} from '#/Button.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import {tapFinger} from '#/pointer.fixture.ts';
import {RadioMenuSection} from '#/RadioMenuSection.tsx';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test('a touch choice closes the menu and keeps its controlled selection on reopening', async () => {
  const screen = await render(<Choices />);
  const trigger = screen.getByRole('button', {name: 'Show'});
  await tapFinger(trigger.element());
  const output = screen.getByRole('menuitemradio', {name: 'Output'});
  expect(output.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await tapFinger(output.element());
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await tapFinger(trigger.element());
  await expect.element(output).toHaveAttribute('aria-checked', 'true');
});

/*
 * Helpers.
 */

function Choices() {
  const [keys, setKeys] = useState<Set<string | number> | 'all'>(new Set(['code']));
  return (
    <MenuTrigger>
      <Button>Show</Button>
      <Menu>
        <RadioMenuSection title="Show" selectedKeys={keys} onSelectionChange={setKeys}>
          <MenuItem id="code">Code</MenuItem>
          <MenuItem id="output">Output</MenuItem>
        </RadioMenuSection>
      </Menu>
    </MenuTrigger>
  );
}
