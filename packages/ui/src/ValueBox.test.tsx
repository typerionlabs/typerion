import '#/index.css';
import {useEffect, useState} from 'react';
import {flushSync} from 'react-dom';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ValueBox} from '#/ValueBox.tsx';

/*
 * Types.
 */

type Availability = 'enabled' | 'disabled';

/*
 * Constants.
 */

const INITIAL_VALUE = 4;

/*
 * Tests.
 */

test('typing survives a parent render before its input handler reads the value', async () => {
  const screen = await render(<RenderingValue />);
  const input = screen.getByRole('textbox', {name: 'Mass, typed'});
  await userEvent.fill(input, '9');
  await userEvent.keyboard('{Enter}');
  await expect.element(screen.getByRole('status')).toHaveTextContent('9');
});

test('disabling discards uncommitted typing without saving or reviving it on enable', async () => {
  const screen = await render(<KeptValue availability="enabled" />);
  const input = screen.getByRole('textbox', {name: 'Mass, typed'});
  await userEvent.fill(input, '9');

  await screen.rerender(<KeptValue availability="disabled" />);
  await expect.element(input).toBeDisabled();
  await expect.element(input).toHaveValue(String(INITIAL_VALUE));
  await expect.element(screen.getByRole('status')).toHaveTextContent(String(INITIAL_VALUE));

  await screen.rerender(<KeptValue availability="enabled" />);
  await expect.element(input).toBeEnabled();
  await expect.element(input).toHaveValue(String(INITIAL_VALUE));
  await userEvent.fill(input, '7');
  await userEvent.keyboard('{Enter}');
  await expect.element(screen.getByRole('status')).toHaveTextContent('7');
});

/*
 * Helpers.
 */

function KeptValue({availability}: {readonly availability: Availability}) {
  const [value, setValue] = useState(INITIAL_VALUE);
  const interaction = availability === 'disabled' ? {isDisabled: true as const} : {onCommit: setValue};
  return (
    <>
      <ValueBox id="mass-value" name="Mass" value={value} min={0} max={10} className="" {...interaction} />
      <output>{value}</output>
    </>
  );
}

function RenderingValue() {
  const [value, setValue] = useState(INITIAL_VALUE);
  const [renders, setRenders] = useState(0);
  useEffect(() => {
    const render = (): void => flushSync(() => setRenders(count => count + 1));
    document.addEventListener('input', render, true);
    return () => document.removeEventListener('input', render, true);
  }, []);
  return (
    <>
      <ValueBox
        id="rendering-value"
        name="Mass"
        value={value}
        min={0}
        max={10}
        className={String(renders)}
        onCommit={setValue}
      />
      <output>{value}</output>
    </>
  );
}
