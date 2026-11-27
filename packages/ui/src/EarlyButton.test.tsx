import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {EARLY_PRESS_OWNER_ATTRIBUTE} from '#/EarlyButton.tsx';
import {copyGlyph} from '#/glyphs.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {IconButton} from '#/IconButton.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import {NativeButton} from '#/NativeButton.tsx';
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

test('a native stand-in leaves its early press for the real menu that replaces it', async () => {
  const root = document.documentElement;
  const previous = root.getAttribute(EARLY_PRESS_OWNER_ATTRIBUTE);
  root.setAttribute(EARLY_PRESS_OWNER_ATTRIBUTE, 'retiring-owner');
  onTestFinished(() => {
    if (previous === null) {
      root.removeAttribute(EARLY_PRESS_OWNER_ATTRIBUTE);
    } else {
      root.setAttribute(EARLY_PRESS_OWNER_ATTRIBUTE, previous);
    }
  });
  function WaitingMenu() {
    const [isReady, setIsReady] = useState(false);
    return (
      <>
        <div id="retiring-owner">
          {isReady ? (
            <Button id="waiting-account" data-early-action="account">
              Account
            </Button>
          ) : (
            <NativeButton id="waiting-account" data-early-action="account" beforeHydration="handoff">
              Account
            </NativeButton>
          )}
        </div>
        {isReady && (
          <MenuTrigger>
            <Button data-early-action="account">Current account</Button>
            <Menu aria-label="Account">
              <MenuItem id="settings">Settings</MenuItem>
            </Menu>
          </MenuTrigger>
        )}
        <Button onPress={() => setIsReady(true)}>Load menu</Button>
      </>
    );
  }
  const server = renderOnServer(<WaitingMenu />);
  await userEvent.click(page.getByRole('button', {name: 'Account', exact: true}));
  await userEvent.click(page.getByRole('button', {name: 'Account', exact: true}));
  await server.hydrate();
  await expect.element(page.getByRole('menu', {name: 'Account'})).not.toBeInTheDocument();
  await userEvent.click(page.getByRole('button', {name: 'Load menu'}));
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
