import {useState} from 'react';
import {expect, test} from 'vitest';
import {userEvent} from 'vitest/browser';

import {useEarlyInput} from '#/earlyInput.ts';
import {queryServerElement, renderOnServer} from '#/hydration.fixture.tsx';

/*
 * Types.
 */

type Availability = 'enabled' | 'disabled';

type InitialAvailability = {availability: Availability};

/*
 * Tests.
 */

test('an early move disabled before adoption is consumed without later replay', async () => {
  const initial: InitialAvailability = {availability: 'enabled'};
  const server = renderOnServer(<EarlyValue initial={initial} />);
  const input = queryServerElement<HTMLInputElement>(server.container, 'input');
  await userEvent.fill(input, '9');

  initial.availability = 'disabled';
  input.disabled = true;
  await server.hydrate();
  const output = queryServerElement<HTMLOutputElement>(server.container, 'output');
  expect(output.value).toBe('4');

  await userEvent.click(queryServerElement<HTMLButtonElement>(server.container, 'button'));
  expect(input.disabled).toBe(false);
  expect(input.value).toBe('4');
  expect(output.value).toBe('4');
});

test('a newly painted control with a retired control’s id adopts its own early input', async () => {
  const initial: InitialAvailability = {availability: 'enabled'};
  const retired = renderOnServer(<EarlyValue initial={initial} />);
  await retired.hydrate();
  retired.container.remove();

  const next = renderOnServer(<EarlyValue initial={initial} />);
  const input = queryServerElement<HTMLInputElement>(next.container, 'input');
  await userEvent.fill(input, '9');
  await next.hydrate();

  expect(input.value).toBe('9');
  expect(queryServerElement<HTMLOutputElement>(next.container, 'output').value).toBe('9');
});

/*
 * Helpers.
 */

function EarlyValue({initial}: {readonly initial: Readonly<InitialAvailability>}) {
  const [availability, setAvailability] = useState(initial.availability);
  const [value, setValue] = useState('4');
  useEarlyInput('early-value', setValue, availability);
  return (
    <>
      <label htmlFor="early-value">Value</label>
      <input
        id="early-value"
        value={value}
        disabled={availability === 'disabled'}
        onChange={event => {
          if (availability === 'enabled') {
            setValue(event.currentTarget.value);
          }
        }}
      />
      <button type="button" onClick={() => setAvailability('enabled')}>
        Enable
      </button>
      <output>{value}</output>
    </>
  );
}
