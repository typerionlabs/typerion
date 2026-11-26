import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import axe from 'axe-core';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {createMemoryHost} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';

const STORAGE_KEY = 'typerion:key-bindings';
const THEME_STORAGE_KEY = 'typerion:theme';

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
    <AppProvider host={host} queryClient={new QueryClient()}>
      <AppShell currentId={undefined}>
        <PageFrame title="Notebooks">
          <h1>Notebooks</h1>
        </PageFrame>
      </AppShell>
    </AppProvider>
  );
  await userEvent.click(screen.getByRole('button', {name: 'Show sidebar', exact: true}));
  const gear = screen.getByRole('button', {name: 'Settings', exact: true});
  await userEvent.click(gear);
  await expect.element(screen.getByRole('dialog', {name: 'Settings'})).toBeVisible();
  await expect.element(screen.getByRole('tablist')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('switch', {name: 'Vim key bindings'})).not.toBeChecked();
  await userEvent.click(screen.getByText('Vim key bindings', {exact: true}));
  expect(localStorage.getItem(STORAGE_KEY)).toBe('vim');
  const appearance = screen.getByRole('radiogroup', {name: 'Appearance', exact: true});
  const dark = appearance.getByRole('radio', {name: 'Dark', exact: true});
  await userEvent.click(dark.element());
  await expect.element(dark).toBeChecked();
  const result = await axe.run(document.body);
  expect(result.violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)}))).toEqual([]);
  await userEvent.keyboard('{Escape}');
  await expect.element(gear).toHaveFocus();
  await userEvent.click(gear);
  await expect.element(screen.getByRole('switch', {name: 'Vim key bindings'})).toBeChecked();
  await userEvent.click(screen.getByRole('button', {name: 'Close dialog', exact: true}));
  await expect.element(gear).toHaveFocus();
});

test('initial and client-side section addresses open the chosen section, including the same link again', async () => {
  const host = {
    ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
    slots: {
      settings: [{id: 'files', label: 'Files', render: () => <p>Choose file storage</p>}]
    }
  };
  host.navigate('/#settings/files');
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <h1>Notebooks</h1>
    </AppProvider>
  );
  const dialog = screen.getByRole('dialog', {name: 'Settings'});
  await expect
    .element(dialog.getByRole('tabpanel', {name: 'Files'}).getByText('Choose file storage'))
    .toBeVisible();
  await userEvent.click(dialog.getByRole('button', {name: 'Close dialog'}));
  await expect.element(dialog).not.toBeInTheDocument();
  host.navigate('/#settings/files');
  await expect.element(screen.getByRole('tabpanel', {name: 'Files'})).toBeVisible();
  host.navigate('/#settings/general');
  await expect.element(screen.getByRole('switch', {name: 'Vim key bindings'})).toBeVisible();
});

test.each([
  {width: 1280, height: 900},
  {width: 390, height: 844}
])(
  'Settings keeps its heading and close control reachable while a section scrolls at $width px',
  async ({width, height}) => {
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(1280, 900));
    const host = {
      ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
      slots: {
        settings: [
          {
            id: 'files',
            label: 'Files',
            render: () => (
              <div>
                {Array.from({length: 60}, (_, index) => (
                  <p key={index}>Storage option {index}</p>
                ))}
              </div>
            )
          }
        ]
      }
    };
    host.navigate('/#settings/files');
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <h1>Notebooks</h1>
      </AppProvider>
    );
    const dialog = screen.getByRole('dialog', {name: 'Settings'});
    const panel = dialog.getByRole('tabpanel', {name: 'Files'});
    await expect.element(panel).toBeVisible();
    const close = dialog.getByRole('button', {name: 'Close dialog'});
    const heading = dialog.getByRole('heading', {name: 'Settings', exact: true});
    const before = {
      close: close.element().getBoundingClientRect().top,
      heading: heading.element().getBoundingClientRect().top
    };
    expect(panel.element().scrollHeight).toBeGreaterThan(panel.element().clientHeight);
    expect(
      Math.abs(panel.element().getBoundingClientRect().right - dialog.element().getBoundingClientRect().right)
    ).toBeLessThan(2);
    expect(
      panel.getByText('Storage option 0', {exact: true}).element().getBoundingClientRect().right
    ).toBeLessThan(panel.element().getBoundingClientRect().right);
    await userEvent.click(panel);
    await expect.element(panel).toHaveFocus();
    await userEvent.keyboard('{PageDown}');
    await expect.poll(() => panel.element().scrollTop).toBeGreaterThan(0);
    expect(close.element().getBoundingClientRect().top).toBe(before.close);
    expect(heading.element().getBoundingClientRect().top).toBe(before.heading);
    await expect.element(close).toBeVisible();
    if (width === 390) {
      const box = dialog.element().getBoundingClientRect();
      expect(box.height).toBeGreaterThanOrEqual(height - 1);
      await userEvent.click(dialog.getByRole('button', {name: 'All sections'}));
      await expect.element(dialog.getByRole('tablist')).toBeVisible();
    }
    expect((await axe.run(dialog.element())).violations).toEqual([]);
    await userEvent.click(close);
    await expect.element(dialog).not.toBeInTheDocument();
  }
);

test('Settings waits for section code and data before its first dialog frame', async () => {
  const ready = createDeferred<void>();
  const started = createDeferred<void>();
  const host = {
    ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
    slots: {
      prepareSettings: () => {
        started.resolve();
        return ready.promise;
      },
      settings: [{id: 'account', label: 'Account', render: () => <p>Account controls</p>}]
    }
  };
  host.navigate('/#settings/account');
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <h1>Notebooks</h1>
    </AppProvider>
  );
  await started.promise;
  await expect.element(screen.getByRole('dialog', {name: 'Settings'})).not.toBeInTheDocument();
  ready.resolve();
  await expect.element(screen.getByRole('tabpanel', {name: 'Account'})).toBeVisible();
  await expect.element(screen.getByText('Account controls')).toBeVisible();
});
