import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ToggleGroup} from '#/ToggleGroup.tsx';

test('an empty choice supports arrows, keeps exactly one selection and passes axe', async () => {
  function Example() {
    const [selected, setSelected] = useState<string>();
    return (
      <main>
        <h1>Agent setup</h1>
        <ToggleGroup
          label="Choose your agent"
          selected={selected}
          options={[
            {id: 'first', label: 'First'},
            {id: 'other', label: 'Other agent'}
          ]}
          onChange={setSelected}
        />
      </main>
    );
  }
  const screen = await render(<Example />);
  const first = screen.getByRole('radio', {name: 'First', exact: true});
  const other = screen.getByRole('radio', {name: 'Other agent', exact: true});
  await expect.element(first).toHaveAttribute('aria-checked', 'false');
  await expect.element(other).toHaveAttribute('aria-checked', 'false');
  await userEvent.keyboard('{Tab}{ArrowRight}');
  await expect.element(other).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect.element(other).toHaveAttribute('aria-checked', 'true');
  await other.click();
  await expect.element(other).toHaveAttribute('aria-checked', 'true');
  await first.click();
  await expect.element(first).toHaveAttribute('aria-checked', 'true');
  await expect.element(other).toHaveAttribute('aria-checked', 'false');
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
