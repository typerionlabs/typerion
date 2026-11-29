import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {copyGlyph} from '#/deferredGlyphs.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {IconButton} from '#/IconButton.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import {TextField} from '#/TextField.tsx';

/*
 * Tests.
 */

for (const kind of ['label', 'icon'] as const) {
  test(`an early repeated ${kind} press runs once after hydration`, async () => {
    const pressed = vi.fn();
    const tree =
      kind === 'label' ? (
        <Button onPress={pressed}>Copy</Button>
      ) : (
        <IconButton glyph={copyGlyph} label="Copy" onPress={pressed} />
      );
    const server = renderOnServer(tree);
    await userEvent.click(page.getByRole('button', {name: 'Copy', exact: true}));
    await userEvent.click(page.getByRole('button', {name: 'Copy', exact: true}));
    await server.hydrate();
    await expect.poll(() => pressed.mock.calls.length).toBe(1);
  });
}

test('an early menu press opens the real React Aria menu after hydration', async () => {
  const server = renderOnServer(
    <MenuTrigger>
      <Button>Account</Button>
      <Menu aria-label="Account">
        <MenuItem id="settings">Settings</MenuItem>
      </Menu>
    </MenuTrigger>
  );
  await userEvent.click(page.getByRole('button', {name: 'Account'}));
  await server.hydrate();
  await expect.element(page.getByRole('menu', {name: 'Account'})).toBeVisible();
});

test('an early form submission waits for adopted fields and runs once without a page load', async () => {
  const submitted = vi.fn();
  function Form() {
    const [email, setEmail] = useState('');
    return (
      <form
        onSubmit={event => {
          event.preventDefault();
          submitted(email);
        }}
      >
        <TextField label="Email" autoComplete="email" value={email} onChange={setEmail} isRequired />
        <Button type="submit">Sign in</Button>
      </form>
    );
  }
  const server = renderOnServer(<Form />);
  await userEvent.fill(page.getByRole('textbox', {name: 'Email'}), 'reader@example.test');
  await userEvent.click(page.getByRole('button', {name: 'Sign in'}));
  await userEvent.click(page.getByRole('button', {name: 'Sign in'}));
  await server.hydrate();
  await expect.poll(() => submitted.mock.calls).toEqual([['reader@example.test']]);
});
