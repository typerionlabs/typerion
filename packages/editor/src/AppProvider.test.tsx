import '#/index.css';
import {createSlice} from '@reduxjs/toolkit';
import {QueryClient} from '@tanstack/react-query';
import {Button, Dialog, Link, LinkProvider, Menu, MenuItem, MenuTrigger} from '@typerionlabs/ui';
import {useLayoutEffect, useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider, useApp} from '#/AppProvider.tsx';
import type {AppContextValue} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {createMemoryHost} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {useAppStore} from '#/state/app.ts';
import type {AppStore} from '#/state/app.ts';
import type {PreferenceChange} from '#/types/preferences.ts';

/*
 * Constants.
 */

const STORAGE_KEY = 'typerion:key-bindings';
const DESKTOP = {width: 1280, height: 900};
const PHONE = {width: 390, height: 844};

/*
 * Tests.
 */

test('a host menu opens the shared Settings dialog and dismissal returns to its opener', async () => {
  const host = {
    ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
    slots: {
      corner: <SettingsMenu />,
      settings: [
        {
          id: 'extra',
          label: 'Extra choices',
          render: ({onClose}: {onClose: () => void}) => <HostSettings onClose={onClose} />
        }
      ]
    }
  };
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <AppShell currentId={undefined}>
        <PageFrame title="Notebooks">
          <h1>Notebooks</h1>
        </PageFrame>
      </AppShell>
    </AppProvider>
  );
  await userEvent.click(screen.getByRole('button', {name: 'Show sidebar', exact: true}));
  const opener = screen.getByRole('button', {name: 'Page menu', exact: true});
  await userEvent.click(opener);
  await userEvent.click(screen.getByRole('menuitem', {name: 'Open settings', exact: true}));
  await expect.element(screen.getByRole('dialog', {name: 'Settings', exact: true})).toBeVisible();
  await userEvent.click(screen.getByRole('tab', {name: 'Extra choices', exact: true}));
  await expect.element(screen.getByText('Host settings content', {exact: true})).toBeVisible();
  await userEvent.click(screen.getByRole('button', {name: 'Confirm extra choices', exact: true}));
  await expect.element(screen.getByRole('dialog', {name: 'Confirm choices', exact: true})).toBeVisible();
  await userEvent.click(screen.getByRole('button', {name: 'Finish extra choices', exact: true}));
  await expect.element(opener).toHaveFocus();
});

test.each(['menu', 'address'] as const)(
  'Settings from a %s waits for section code before exposing its complete navigation',
  async entry => {
    await page.viewport(DESKTOP.width, DESKTOP.height);
    const ready = createDeferred<void>();
    const loadSettings = vi.fn(async () => {
      await ready.promise;
      return [
        {id: 'account', label: 'Account', render: () => <Button>Delete account…</Button>},
        {id: 'agents', label: 'Agents', render: () => <p>No agents connected.</p>}
      ];
    });
    const host = {
      ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
      slots: {loadSettings}
    };
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <RestoreChoices />
      </AppProvider>
    );
    expect(loadSettings).not.toHaveBeenCalled();
    if (entry === 'address') {
      host.navigate('/#settings/account');
    } else {
      await screen.getByRole('button', {name: 'Show settings', exact: true}).click();
    }
    await expect.poll(() => loadSettings.mock.calls.length).toBe(1);
    await expect.element(screen.getByRole('dialog', {name: 'Settings', exact: true})).not.toBeInTheDocument();
    ready.resolve();
    const dialog = screen.getByRole('dialog', {name: 'Settings', exact: true});
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('tab', {name: 'Account', exact: true}).click();
    expect(dialog.getByRole('button', {name: 'Delete account…'}).element()).toBeVisible();
    await dialog.getByRole('tab', {name: 'Agents', exact: true}).click();
    expect(dialog.getByText('No agents connected.', {exact: true}).element()).toBeVisible();
  }
);

test('post-paint idle prepares complete Settings without opening it', async () => {
  const idle: {run?: IdleRequestCallback} = {};
  vi.spyOn(window, 'requestIdleCallback').mockImplementation(callback => {
    idle.run = callback;
    return 1;
  });
  vi.spyOn(window, 'cancelIdleCallback').mockImplementation(() => undefined);
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  const loadSettings = vi.fn(async () => [
    {id: 'account', label: 'Account', render: () => <Button>Delete account…</Button>},
    {id: 'agents', label: 'Agents', render: () => <Button>Copy address</Button>}
  ]);
  const host = {
    ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
    slots: {loadSettings}
  };
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <AppShell currentId={undefined}>
        <PageFrame title="Notebooks">
          <RestoreChoices />
        </PageFrame>
      </AppShell>
    </AppProvider>
  );
  await expect.poll(() => idle.run).toBeDefined();
  expect(loadSettings).not.toHaveBeenCalled();
  idle.run!({didTimeout: false, timeRemaining: () => 50});
  await expect.poll(() => loadSettings.mock.calls.length).toBe(1);
  await expect.element(screen.getByRole('dialog', {name: 'Settings', exact: true})).not.toBeInTheDocument();
  await screen.getByRole('button', {name: 'Show settings', exact: true}).click();
  const dialog = screen.getByRole('dialog', {name: 'Settings', exact: true});
  await expect.element(dialog.getByRole('tab', {name: 'Agents', exact: true})).toBeVisible();
  await dialog.getByRole('tab', {name: 'Agents', exact: true}).click();
  await expect.element(dialog.getByRole('button', {name: 'Copy address', exact: true})).toBeVisible();
  expect(loadSettings).toHaveBeenCalledOnce();
});

test('failed idle preparation leaves the page usable', async () => {
  const ready = createDeferred<[]>();
  const loadSettings = vi.fn(() => ready.promise);
  const queryClient = new QueryClient();
  onTestFinished(() => queryClient.clear());
  const host = {
    ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
    slots: {loadSettings}
  };
  const screen = await render(
    <AppProvider host={host} queryClient={queryClient}>
      <AppShell currentId={undefined}>
        <PageFrame title="Notebooks">
          <NavigationTarget />
        </PageFrame>
      </AppShell>
    </AppProvider>
  );
  await expect.poll(() => loadSettings.mock.calls.length).toBe(1);
  ready.reject(new Error('Settings code is unavailable.'));
  await expect.poll(() => queryClient.isFetching({queryKey: ['settings-sections']})).toBe(0);
  await screen.getByRole('button', {name: 'Use page', exact: true}).click();
  await expect.element(screen.getByText('The page is usable.', {exact: true})).toBeVisible();
});

test('Settings above the phone drawer returns focus without stranding the drawer', async () => {
  await page.viewport(PHONE.width, PHONE.height);
  onTestFinished(() => page.viewport(DESKTOP.width, DESKTOP.height));
  const screen = await render(
    <AppProvider
      host={createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'})}
      queryClient={new QueryClient()}
    >
      <AppShell currentId={undefined}>
        <PageFrame title="Notebooks">
          <h1>Notebooks</h1>
        </PageFrame>
      </AppShell>
    </AppProvider>
  );
  const trigger = screen.getByRole('button', {name: 'Show sidebar', exact: true});
  await userEvent.click(trigger);
  const drawer = screen.getByRole('dialog', {name: 'Your notebooks', exact: true});
  const gear = drawer.getByRole('button', {name: 'Settings', exact: true});
  await userEvent.click(gear);
  await screen.getByRole('menuitem', {name: 'Settings', exact: true}).click();
  const settings = screen.getByRole('dialog', {name: 'Settings', exact: true});
  await expect.element(settings).toBeVisible();
  await userEvent.click(screen.getByRole('button', {name: 'Close dialog', exact: true}));
  await expect.element(settings).not.toBeInTheDocument();
  await expect.element(gear).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await expect.element(drawer).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
});

test('navigation from Settings retires the containing phone drawer even on the same path', async () => {
  await page.viewport(PHONE.width, PHONE.height);
  onTestFinished(() => page.viewport(DESKTOP.width, DESKTOP.height));
  const host = {
    ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
    slots: {
      settings: [
        {
          id: 'help',
          label: 'Help',
          render: ({onNavigate}: {readonly onNavigate: () => void}) => (
            <Link href="/" onPress={onNavigate}>
              Return to page
            </Link>
          )
        }
      ]
    }
  };
  const screen = await render(
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={new QueryClient()}>
        <AppShell currentId={undefined}>
          <PageFrame title="Notebooks">
            <NavigationTarget />
          </PageFrame>
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
  await screen.getByRole('button', {name: 'Show sidebar', exact: true}).click();
  const drawer = screen.getByRole('dialog', {name: 'Your notebooks', exact: true});
  await drawer.getByRole('button', {name: 'Settings', exact: true}).click();
  await screen.getByRole('menuitem', {name: 'Settings', exact: true}).click();
  const settings = screen.getByRole('dialog', {name: 'Settings', exact: true});
  await expect.element(settings).toBeVisible();
  await settings.getByRole('tab', {name: 'Help', exact: true}).click();
  await settings.getByRole('link', {name: 'Return to page'}).click();
  await expect.element(settings).not.toBeInTheDocument();
  await expect.element(drawer).not.toBeInTheDocument();
  await screen.getByRole('button', {name: 'Use page'}).click();
  await expect.element(screen.getByText('The page is usable.')).toBeVisible();
});

test('silent restoration and storage never notify, while edits use the current observer', async () => {
  const previous = localStorage.getItem(STORAGE_KEY);
  onTestFinished(() => {
    if (previous === null) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, previous);
    }
    window.dispatchEvent(new StorageEvent('storage', {key: STORAGE_KEY, newValue: previous}));
  });
  const firstChanges: PreferenceChange[] = [];
  const currentChanges: PreferenceChange[] = [];
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const query = new QueryClient();
  const tree = (onChange: (change: PreferenceChange) => void) => (
    <AppProvider host={host} queryClient={query} onPreferenceChange={onChange}>
      <RestoreChoices />
    </AppProvider>
  );
  const screen = await render(tree(change => firstChanges.push(change)));
  await userEvent.click(screen.getByRole('button', {name: 'Restore choices', exact: true}));
  await userEvent.click(screen.getByRole('button', {name: 'Show settings', exact: true}));
  const vim = screen.getByRole('switch', {name: 'Vim key bindings', exact: true});
  await expect.element(vim).toBeChecked();
  expect(firstChanges).toEqual([]);
  await screen.rerender(tree(change => currentChanges.push(change)));
  await userEvent.click(screen.getByText('Vim key bindings', {exact: true}));
  expect(firstChanges).toEqual([]);
  expect(currentChanges).toEqual([{key: 'keyBindings', value: 'standard'}]);
  window.dispatchEvent(new StorageEvent('storage', {key: STORAGE_KEY, newValue: 'vim'}));
  await expect.element(vim).toBeChecked();
  expect(currentChanges).toEqual([{key: 'keyBindings', value: 'standard'}]);
});

test('an owner scope change replaces private reducers and draft access without replacing the sidebar', async () => {
  await page.viewport(DESKTOP.width, DESKTOP.height);
  const previousChoice = document.documentElement.dataset.sidebar;
  document.documentElement.dataset.sidebar = 'open';
  onTestFinished(() => {
    if (previousChoice === undefined) {
      delete document.documentElement.dataset.sidebar;
    } else {
      document.documentElement.dataset.sidebar = previousChoice;
    }
  });
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const queryClient = new QueryClient();
  const privateSlice = createSlice({
    name: 'privateDraft',
    initialState: {source: 'Private source'},
    reducers: {}
  });
  const captured: {store?: AppStore; drafts?: AppContextValue['drafts']} = {};
  const draw = (scope: number) => (
    <AppProvider host={host} queryClient={queryClient} scope={scope}>
      <AppShell currentId={undefined}>
        <ProviderCapture capture={(store, drafts) => Object.assign(captured, {store, drafts})} />
      </AppShell>
    </AppProvider>
  );
  const screen = await render(draw(0));
  const sidebar = screen.getByRole('navigation', {name: 'Your notebooks', exact: true}).element();
  const before = sidebar.getBoundingClientRect().toJSON();
  const previousStore = captured.store!;
  const previousDrafts = captured.drafts;
  previousStore.reducer.inject(privateSlice);
  previousStore.dispatch({type: 'read-private-draft'});
  expect(previousStore.getState()).toHaveProperty('privateDraft.source', 'Private source');
  await screen.rerender(draw(1));
  expect(captured.store).not.toBe(previousStore);
  expect(captured.drafts).not.toBe(previousDrafts);
  expect(captured.store!.getState()).not.toHaveProperty('privateDraft');
  expect(screen.getByRole('navigation', {name: 'Your notebooks', exact: true}).element()).toBe(sidebar);
  expect(sidebar.getBoundingClientRect().toJSON()).toEqual(before);
});

/*
 * Helpers.
 */

function ProviderCapture({capture}: {capture: (store: AppStore, drafts: AppContextValue['drafts']) => void}) {
  const store = useAppStore();
  const {drafts} = useApp();
  useLayoutEffect(() => {
    capture(store, drafts);
  }, [capture, store, drafts]);
  return (
    <PageFrame title="Notebooks">
      <h1>Notebooks</h1>
    </PageFrame>
  );
}

function HostSettings({onClose}: {onClose: () => void}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <p>Host settings content</p>
      <Button onPress={() => setIsOpen(true)}>Confirm extra choices</Button>
      <Dialog
        title="Confirm choices"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        actions={<Button onPress={onClose}>Finish extra choices</Button>}
      >
        <p>Apply these choices and close Settings.</p>
      </Dialog>
    </>
  );
}

function SettingsMenu() {
  const {openSettings} = useApp();
  return (
    <MenuTrigger>
      <Button>Page menu</Button>
      <Menu aria-label="Page options">
        <MenuItem id="settings" onAction={openSettings}>
          Open settings
        </MenuItem>
      </Menu>
    </MenuTrigger>
  );
}

function RestoreChoices() {
  const {openSettings, readPreferences, restorePreferences} = useApp();
  return (
    <>
      <Button onPress={() => restorePreferences({...readPreferences(), keyBindings: 'vim'})}>
        Restore choices
      </Button>
      <Button onPress={openSettings}>Show settings</Button>
    </>
  );
}

function NavigationTarget() {
  const [hasUsedPage, setHasUsedPage] = useState(false);
  return (
    <>
      <h1>Notebooks</h1>
      <Button onPress={() => setHasUsedPage(true)}>Use page</Button>
      {hasUsedPage && <p>The page is usable.</p>}
    </>
  );
}
