import '#/index.css';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {tapFinger} from '#/pointer.fixture.ts';
import {ToggleGroup} from '#/ToggleGroup.tsx';

const TOUCH_TARGET_PX = 44;
const COLUMN_WIDTH_PX = 288;

test('wrapping choices have nonoverlapping finger-sized targets and one selected option', async () => {
  function Example() {
    const [selected, setSelected] = useState<string>();
    return (
      <div style={{width: COLUMN_WIDTH_PX}}>
        <ToggleGroup
          label="Choose your agent"
          selected={selected}
          options={[
            {id: 'claude-code', label: 'Claude Code'},
            {id: 'codex', label: 'Codex'},
            {id: 'vscode', label: 'VS Code'},
            {id: 'other', label: 'Other agent'}
          ]}
          onChange={setSelected}
        />
      </div>
    );
  }
  const screen = await render(<Example />);
  const buttons = screen.getByRole('radio').elements();
  for (const button of buttons) {
    const box = button.getBoundingClientRect();
    expect(box.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(box.right).toBeLessThanOrEqual(COLUMN_WIDTH_PX);
  }
  const first = buttons[0]!;
  const last = buttons.at(-1)!;
  expect(last.getBoundingClientRect().top).toBeGreaterThan(first.getBoundingClientRect().top);
  await tapFinger(last);
  await expect.element(last).toHaveAttribute('aria-checked', 'true');
  await expect.element(first).toHaveAttribute('aria-checked', 'false');
});
