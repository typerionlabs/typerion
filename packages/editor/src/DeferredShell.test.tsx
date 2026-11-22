import {QueryClient} from '@tanstack/react-query';
import {lazy} from 'react';
import {renderToString} from 'react-dom/server';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {DeferredShell} from '#/DeferredShell.tsx';
import type {DeferredSidebarProps} from '#/DeferredShell.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {SHELL_SCRIPT} from '#/shellScript.ts';
import {SidebarToggle} from '#/SidebarToggle.tsx';

/*
 * Tests.
 */

test('the server renders the reader sidebar opener without loading its contents', () => {
  const load = vi.fn(async () => ({default: Sidebar}));
  const markup = renderToString(
    <DeferredShell Sidebar={lazy(load)} Script={Script}>
      <header data-page-bar>
        <SidebarToggle placement="page" />
      </header>
      <h1>Tides</h1>
    </DeferredShell>
  );
  const container = document.createElement('div');
  container.innerHTML = markup;
  expect(container.querySelector('header button')?.getAttribute('aria-label')).toBe('Open sidebar');
  expect(load).not.toHaveBeenCalled();
  expect(container.querySelector('nav')?.textContent).not.toContain('New notebook');
});

test('opening the deferred sidebar keeps the reader mounted and hands the drawer to the app', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  const choice = document.documentElement.dataset.sidebar;
  onTestFinished(async () => {
    await page.viewport(previous.width, previous.height);
    if (choice === undefined) {
      delete document.documentElement.dataset.sidebar;
    } else {
      document.documentElement.dataset.sidebar = choice;
    }
  });
  await page.viewport(390, 844);
  document.documentElement.dataset.sidebar = 'closed';
  const screen = await render(
    <DeferredShell Sidebar={lazy(async () => ({default: Sidebar}))} Script={Script}>
      <main>
        <header data-page-bar>
          <SidebarToggle placement="page" />
        </header>
        <input aria-label="Reader note" defaultValue="Keep this" />
      </main>
    </DeferredShell>
  );
  const input = screen.getByRole('textbox', {name: 'Reader note'}).element();
  const script = document.createElement('script');
  script.textContent = SHELL_SCRIPT;
  document.head.appendChild(script);
  script.remove();
  await userEvent.click(screen.getByRole('button', {name: 'Open sidebar', exact: true}));
  const drawer = page.getByRole('dialog', {name: 'Your notebooks', exact: true});
  await expect.element(drawer).toBeVisible();
  await expect.element(drawer.getByRole('button', {name: 'New notebook', exact: true})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(drawer).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', {name: 'Reader note'}).element()).toBe(input);
  await expect.element(screen.getByRole('button', {name: 'Open sidebar', exact: true})).toHaveFocus();
});

/*
 * Helpers.
 */

function Sidebar(props: DeferredSidebarProps) {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  return (
    <AppProvider host={host} queryClient={new QueryClient()}>
      <AppShell currentId={undefined} sidebarMount={props}>
        {undefined}
      </AppShell>
    </AppProvider>
  );
}

function Script({children}: {children: string}) {
  return <script dangerouslySetInnerHTML={{__html: children}} />;
}
