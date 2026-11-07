import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {TextField} from '#/TextField.tsx';

/*
 * Tests.
 */

test('a field takes keyboard focus by its label and reports what is typed', async () => {
  const onChange = vi.fn();
  const screen = await render(<TextField label="Name" value="" onChange={onChange} autoComplete="name" />);
  const input = screen.getByRole('textbox', {name: 'Name'});

  await userEvent.keyboard('{Tab}');
  await expect.element(input).toHaveFocus();
  await userEvent.keyboard('A');

  expect(onChange).toHaveBeenCalledWith('A');
});

test('a disabled field takes no typing, and an empty one shows its placeholder', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <>
      <TextField label="Name" value="" onChange={onChange} autoComplete="name" isDisabled />
      <TextField
        label="Email"
        value=""
        onChange={() => undefined}
        autoComplete="email"
        placeholder="you@example.com"
      />
    </>
  );

  await expect.element(screen.getByRole('textbox', {name: 'Name'})).toBeDisabled();
  await expect
    .element(screen.getByRole('textbox', {name: 'Email'}))
    .toHaveAttribute('placeholder', 'you@example.com');
});

test('a problem replaces the description, marks the field invalid and describes it', async () => {
  const screen = await render(
    <TextField
      label="Email"
      value="milo@"
      onChange={() => undefined}
      autoComplete="email"
      type="email"
      description="Where we send sign-in links."
      problem="Enter a whole email address."
    />
  );
  const input = screen.getByRole('textbox', {name: 'Email'});

  await expect.element(input).toHaveAttribute('aria-invalid', 'true');
  await expect.element(input).toHaveAccessibleDescription('Enter a whole email address.');
  await expect.element(screen.getByText('Where we send sign-in links.')).not.toBeInTheDocument();
});

test('a field with rows is a text area', async () => {
  const screen = await render(
    <TextField label="Description" value="" onChange={() => undefined} autoComplete="off" rows={3} />
  );

  await expect.element(screen.getByRole('textbox', {name: 'Description'})).toHaveAttribute('rows', '3');
});
