import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {THEME_SCRIPT} from '@typerionlabs/ui';
import axe from 'axe-core';
import {beforeAll, expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppShell} from '#/AppShell.tsx';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';

const STORAGE_KEY = 'typerion:key-bindings';
const THEME_STORAGE_KEY = 'typerion:theme';

beforeAll(() => {
  const script = document.createElement('script');
  script.textContent = THEME_SCRIPT;
  document.head.append(script);
});

test('the sidebar gear opens local appearance and editor settings, and every dismissal restores it', async () => {
  const previous = localStorage.getItem(STORAGE_KEY);
  const previousTheme = localStorage.getItem(THEME_STORAGE_KEY);
  localStorage.removeItem(STORAGE_KEY);
  onTestFinished(() => {
    if (previous === null) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, previous);
    }
    if (previousTheme === null) {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, previousTheme);
    }
    window.dispatchEvent(new StorageEvent('storage', {key: THEME_STORAGE_KEY}));
  });
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(
    <EditorProvider host={host} queryClient={new QueryClient()}>
      <AppShell currentId={undefined}>
        <h1>Notebooks</h1>
      </AppShell>
    </EditorProvider>
  );
  const gear = screen.getByRole('button', {name: 'Settings', exact: true});
  await userEvent.click(gear);
  await expect.element(screen.getByRole('dialog', {name: 'Settings'})).toBeVisible();
  await expect.element(screen.getByRole('switch', {name: 'Vim key bindings'})).not.toBeChecked();
  await userEvent.click(screen.getByText('Vim key bindings', {exact: true}));
  expect(localStorage.getItem(STORAGE_KEY)).toBe('vim');
  const appearance = screen.getByRole('radiogroup', {name: 'Appearance', exact: true});
  const dark = appearance.getByRole('radio', {name: 'Dark', exact: true});
  await userEvent.click(dark);
  await expect.element(dark).toBeChecked();
  const result = await axe.run(document.body);
  expect(result.violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)}))).toEqual([]);
  await userEvent.keyboard('{Escape}');
  await expect.element(gear).toHaveFocus();
  await userEvent.click(gear);
  await expect.element(screen.getByRole('switch', {name: 'Vim key bindings'})).toBeChecked();
  await userEvent.click(screen.getByRole('button', {name: 'Done', exact: true}));
  await expect.element(gear).toHaveFocus();
  await userEvent.click(gear);
  const backdrop = document.querySelector('.ty-dialog__overlay');
  if (backdrop === null) {
    throw new Error('Settings has no modal backdrop.');
  }
  await userEvent.click(page.elementLocator(backdrop), {position: {x: 2, y: 2}});
  await expect.element(screen.getByRole('dialog', {name: 'Settings'})).not.toBeInTheDocument();
  await expect.element(gear).toHaveFocus();
});
