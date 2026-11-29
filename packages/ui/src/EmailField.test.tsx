import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {EmailField} from '#/EmailField.tsx';

test('a problem replaces the description, marks the field invalid and describes it', async () => {
  const screen = await render(
    <EmailField
      label="Email"
      value="milo@"
      onChange={() => undefined}
      autoComplete="email"
      description="Where we send sign-in links."
      problem="Enter a whole email address."
    />
  );
  const input = screen.getByRole('textbox', {name: 'Email'});

  await expect.element(input).toHaveAttribute('aria-invalid', 'true');
  await expect.element(input).toHaveAccessibleDescription('Enter a whole email address.');
  await expect.element(screen.getByText('Where we send sign-in links.')).not.toBeInTheDocument();
});

test('native email validation refuses malformed addresses before submission', async () => {
  const submit = vi.fn();
  const screen = await render(
    <form
      onSubmit={event => {
        event.preventDefault();
        submit();
      }}
    >
      <EmailField label="Email" value="milo@" onChange={() => undefined} autoComplete="email" isRequired />
      <button type="submit">Continue</button>
    </form>
  );
  await userEvent.click(screen.getByRole('button', {name: 'Continue'}));
  await expect.element(screen.getByRole('textbox', {name: 'Email'})).toBeInvalid();
  expect(submit).not.toHaveBeenCalled();
});
