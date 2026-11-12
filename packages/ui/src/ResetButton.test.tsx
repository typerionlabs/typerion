import '#/index.css';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ResetButton} from '#/ResetButton.tsx';

/*
 * Constants.
 */

const DEFAULT_VALUE = 4;
const CHANGED_VALUE = 9;

/*
 * Tests.
 */

test('parent disability keeps a hydrated non-default reset unavailable without a callback', async () => {
  const screen = await render(<KeptReset />);
  const active = screen.getByRole('button', {name: 'Reset Speed'});
  await expect.element(active).toBeEnabled();
  await expect.element(screen.getByRole('button', {name: 'Reset Mass'})).toBeDisabled();

  await userEvent.click(active);
  await expect.element(screen.getByRole('status')).toHaveTextContent(String(DEFAULT_VALUE));
});

/*
 * Helpers.
 */

function KeptReset() {
  const [value, setValue] = useState(CHANGED_VALUE);
  return (
    <>
      <ResetButton name="Mass" isAtDefault={false} className="" isDisabled />
      <ResetButton
        name="Speed"
        isAtDefault={value === DEFAULT_VALUE}
        className=""
        onReset={() => setValue(DEFAULT_VALUE)}
      />
      <output>{value}</output>
    </>
  );
}
