import axe from 'axe-core';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {takeEarlyInput} from '#/earlyInput.ts';
import {renderOnServer} from '#/hydration.fixture.tsx';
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

test('a read-only field takes focus and shows its value to select, and typing never changes it', async () => {
  const onChange = vi.fn();
  const link = 'https://app.example/guest/abcdefghijklmnop';
  const screen = await render(
    <TextField label="Link" value={link} onChange={onChange} autoComplete="off" isReadOnly />
  );
  const input = screen.getByRole('textbox', {name: 'Link'});

  await userEvent.keyboard('{Tab}');
  await expect.element(input).toHaveFocus();
  await expect.element(input).toHaveAttribute('readonly');
  await userEvent.keyboard('A');

  expect(onChange).not.toHaveBeenCalled();
  await expect.element(input).toHaveValue(link);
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

test('an inline label keeps a narrow input beside it and its hint or error on the full row below', async () => {
  const screen = await render(
    <div style={{width: '180px'}}>
      <TextField
        label="Contains"
        labelPlacement="inline"
        autoComplete="off"
        value=""
        onChange={() => undefined}
        description="Matches part of a value."
      />
      <TextField
        label="Number"
        labelPlacement="inline"
        autoComplete="off"
        value=""
        onChange={() => undefined}
        problem="Enter a whole number."
      />
    </div>
  );
  for (const [name, message] of [
    ['Contains', 'Matches part of a value.'],
    ['Number', 'Enter a whole number.']
  ]) {
    const input = screen.getByRole('textbox', {name});
    await expect.element(input).toHaveAccessibleDescription(message);
    const inputElement = input.element();
    const root = inputElement.closest('.ty-text-field__root');
    const label = root?.querySelector('label');
    if (root === null || root === undefined || label === null || label === undefined) {
      throw new Error('The field has no root or label.');
    }
    const rootBox = root.getBoundingClientRect();
    const inputBox = inputElement.getBoundingClientRect();
    const labelBox = label.getBoundingClientRect();
    const messageBox = screen.getByText(message).element().getBoundingClientRect();
    expect(inputBox.left).toBeGreaterThan(labelBox.right);
    expect(inputBox.right).toBeLessThanOrEqual(rootBox.right);
    expect(labelBox.top).toBeLessThan(inputBox.bottom);
    expect(labelBox.bottom).toBeGreaterThan(inputBox.top);
    expect(messageBox.top).toBeGreaterThanOrEqual(inputBox.bottom);
    expect(messageBox.left).toBe(rootBox.left);
    expect(messageBox.right).toBe(rootBox.right);
    expect((await axe.run(root)).violations).toEqual([]);
  }
});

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

test('input recorded before disabled hydration is discarded and never replayed on enabling', async () => {
  const onChange = vi.fn();
  function Page() {
    const [isDisabled, setDisabled] = useState(true);
    const [value, setValue] = useState('Original');
    return (
      <>
        <TextField
          label="Name"
          value={value}
          onChange={next => {
            onChange(next);
            setValue(next);
          }}
          autoComplete="name"
          isDisabled={isDisabled}
        />
        <output>{value}</output>
        <button onClick={() => setDisabled(false)}>Enable</button>
      </>
    );
  }
  const server = renderOnServer(<Page />);
  const input = page.getByRole('textbox', {name: 'Name'}).element() as HTMLInputElement;
  input.disabled = false;
  await userEvent.fill(input, 'Early');
  input.disabled = true;

  await server.hydrate();
  expect(onChange).not.toHaveBeenCalled();
  await expect.element(page.getByText('Original', {exact: true})).toBeVisible();
  await userEvent.click(page.getByRole('button', {name: 'Enable'}));
  await expect.element(page.elementLocator(input)).toHaveValue('Original');
  expect(onChange).not.toHaveBeenCalled();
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
      <TextField
        label="Email"
        name="email"
        type="email"
        value={email}
        onChange={setEmail}
        autoComplete="email"
        isRequired
      />
      <TextField
        label="Password"
        name="password"
        type="password"
        value={password}
        onChange={setPassword}
        autoComplete="current-password"
      />
      <TextField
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
