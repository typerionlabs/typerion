import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {takeEarlyInput} from '#/earlyInput.ts';
import {EmailField} from '#/EmailField.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {PasswordField} from '#/PasswordField.tsx';
import {TextAreaField} from '#/TextAreaField.tsx';
import {TextField} from '#/TextField.tsx';

/*
 * Tests.
 */

test('text fields keep pre-hydration input in controlled state and form submission', async () => {
  const onSubmit = vi.fn();
  const server = renderOnServer(<KeptFields onSubmit={onSubmit} />);
  const name = page.getByLabelText('Name');
  const email = page.getByLabelText('Email');
  const password = page.getByLabelText('Password');
  const description = page.getByLabelText('Description');
  await expect.element(email).toBeInvalid();

  await userEvent.fill(name, 'Ada');
  await userEvent.fill(email, 'ada@example.com');
  await userEvent.fill(password, 'secret');
  await userEvent.fill(description, 'First line\nSecond line');
  await server.hydrate();
  await expect.element(email).toBeValid();

  await expect.element(name).toHaveValue('Ada');
  await expect.element(email).toHaveValue('ada@example.com');
  await expect.element(password).toHaveValue('secret');
  await expect.element(description).toHaveValue('First line\nSecond line');
  await expect.element(email).toBeRequired();

  await userEvent.click(page.getByRole('button', {name: 'Submit'}));
  expect(onSubmit).toHaveBeenCalledWith({
    name: 'Ada',
    email: 'ada@example.com',
    password: 'secret',
    description: 'First line\nSecond line'
  });
  await userEvent.fill(password, 'changed-secret');
  expect(takeEarlyInput(password.element().id)).toBeUndefined();
});

test('clearing a field before hydration keeps the empty controlled value', async () => {
  const onSubmit = vi.fn();
  const server = renderOnServer(<KeptFields onSubmit={onSubmit} />);
  const name = page.getByLabelText('Name');

  await userEvent.fill(name, '');
  await userEvent.fill(page.getByLabelText('Email'), 'ada@example.com');
  await server.hydrate();

  await expect.element(name).toHaveValue('');
  await userEvent.click(page.getByRole('button', {name: 'Submit'}));
  expect(onSubmit).toHaveBeenCalledWith({name: '', email: 'ada@example.com', password: '', description: ''});
});

/*
 * Helpers.
 */

function KeptFields({onSubmit}: {onSubmit: (values: Record<string, FormDataEntryValue>) => void}) {
  const [name, setName] = useState('Original');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [description, setDescription] = useState('');
  return (
    <form
      onSubmit={event => {
        event.preventDefault();
        onSubmit({name, email, password, description});
      }}
    >
      <TextField label="Name" name="name" value={name} onChange={setName} autoComplete="name" />
      <EmailField
        label="Email"
        name="email"
        value={email}
        onChange={setEmail}
        autoComplete="email"
        isRequired
      />
      <PasswordField
        label="Password"
        name="password"
        value={password}
        onChange={setPassword}
        autoComplete="current-password"
      />
      <TextAreaField
        label="Description"
        name="description"
        rows={3}
        value={description}
        onChange={setDescription}
        autoComplete="off"
      />
      <button type="submit">Submit</button>
    </form>
  );
}
