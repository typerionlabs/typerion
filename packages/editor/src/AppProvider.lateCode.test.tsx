import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {countLateCodeReports, withGoneExport} from '@typerionlabs/ui/testing/missing-chunk';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';
import type * as ShortcutsDialogModule from '#/ShortcutsDialog.tsx';

/*
 * Constants.
 */

const chunk = vi.hoisted(() => ({isGone: true, loads: 0}));

vi.mock('#/ShortcutsDialog.tsx', async importOriginal =>
  withGoneExport(chunk, await importOriginal<typeof ShortcutsDialogModule>(), 'ShortcutsDialog')
);

/*
 * Tests.
 */

test('a dialog whose code is gone leaves the page, says so, and opens on the next ask', async () => {
  const reports = countLateCodeReports();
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
  await expect.element(screen.getByRole('heading', {name: 'Notebooks', level: 1})).toBeVisible();

  await userEvent.keyboard('?');

  await expect.poll(() => reports.count).toBeGreaterThan(0);
  await expect.element(screen.getByRole('heading', {name: 'Notebooks', level: 1})).toBeVisible();
  expect(screen.getByRole('dialog', {name: 'Keyboard shortcuts'}).query()).toBeNull();

  chunk.isGone = false;
  await userEvent.keyboard('?');

  await expect.element(screen.getByRole('dialog', {name: 'Keyboard shortcuts'})).toBeVisible();
});
