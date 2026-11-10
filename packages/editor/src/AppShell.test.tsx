import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {LinkProvider} from '@typerionlabs/ui';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {EditorProvider, useEditor} from '#/EditorProvider.tsx';
import {createMemoryHost, OTHER_ID, SAMPLE_ID, SAMPLE_OPENING} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {SIDEBAR_CHROME} from '#/shellScript.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const DESKTOP = {width: 1280, height: 900};
const PHONE = {width: 390, height: 844};
const IMPORTED_ID = 'imported';

/*
 * Tests.
 */

test('a first-visit sidebar stays closed until its button or lasting shortcut toggles the stored column', async () => {
  await prepareShell(DESKTOP, 'closed');
  const screen = await render(<ShellPage currentId={undefined} />);
  const sidebar = screen.getByRole('navigation', {name: 'Your notebooks', includeHidden: true});
  await expect.element(sidebar).not.toBeVisible();
  await screen.getByRole('button', {name: 'Open sidebar'}).click();
  await expect.element(sidebar).toBeVisible();
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('open');
  await userEvent.keyboard('{ControlOrMeta>}b{/ControlOrMeta}');
  await expect.element(sidebar).not.toBeVisible();
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('closed');
});

test('opening a saved notebook retires the phone drawer across distinct route shells', async () => {
  await prepareShell(PHONE, 'closed');
  const screen = await render(<RoutedPage />);
  await screen.getByRole('button', {name: 'Open sidebar'}).click();
  const drawer = screen.getByRole('dialog', {name: 'Your notebooks'});
  await expect.element(drawer).toBeVisible();
  await drawer.getByRole('link', {name: 'sample', exact: true}).click();
  await expect.poll(() => document.querySelector('main h1')?.textContent).toBe('Saved notebook');
  await expect.element(drawer).not.toBeInTheDocument();
});

test('Escape and an actual notebook change close the phone drawer and restore its trigger', async () => {
  await prepareShell(PHONE, 'closed');
  const screen = await render(<ShellPage currentId="sample" />);
  const trigger = screen.getByRole('button', {name: 'Open sidebar'});
  await trigger.click();
  const drawer = screen.getByRole('dialog', {name: 'Your notebooks'});
  await expect.element(drawer).toBeVisible();
  await expect
    .element(drawer.getByRole('link', {name: 'sample', exact: true}))
    .toHaveAttribute('aria-current', 'page');
  await userEvent.keyboard('{Escape}');
  await expect.element(drawer).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await expect.element(drawer).toBeVisible();
  await screen.rerender(<ShellPage currentId="other" />);
  await expect.element(drawer).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('closed');
});

test('crossing the column breakpoint keeps its desktop choice without remembering a phone drawer', async () => {
  await prepareShell(DESKTOP, 'open');
  const screen = await render(<ShellPage currentId={undefined} />);
  await expect.element(screen.getByRole('navigation', {name: 'Your notebooks'})).toBeVisible();
  await page.viewport(PHONE.width, PHONE.height);
  await screen.getByRole('button', {name: 'Open sidebar'}).click();
  await expect.element(screen.getByRole('dialog', {name: 'Your notebooks'})).toBeVisible();
  await page.viewport(DESKTOP.width, DESKTOP.height);
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('navigation', {name: 'Your notebooks'})).toBeVisible();
  await page.viewport(PHONE.width, PHONE.height);
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'Open sidebar'})).toBeVisible();
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('open');
});

test('a retired sidebar import cannot replace the notebook opened while its file was being read', async () => {
  await prepareShell(DESKTOP, 'open');
  const memoryHost = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...memoryHost,
    store: {...memoryHost.store, create: async () => ({id: IMPORTED_ID})}
  };
  const queryClient = new QueryClient();
  const reading = createDeferred<void>();
  const releaseRead = createDeferred<void>();
  const pendingName = 'pending.typerion.md';
  const text = vi.spyOn(File.prototype, 'text').mockImplementation(function (this: File) {
    if (this.name !== pendingName) {
      return Blob.prototype.text.call(this);
    }
    reading.resolve();
    return releaseRead.promise.then(() => Blob.prototype.text.call(this));
  });
  onTestFinished(() => {
    releaseRead.resolve();
    text.mockRestore();
  });
  host.navigate(host.paths.edit(SAMPLE_ID));
  const screen = await render(<ImportRoute host={host} queryClient={queryClient} />);
  const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) {
    throw new Error('The real sidebar file trigger did not mount its native input.');
  }
  await userEvent.upload(input, new File([SAMPLE_OPENING.text], pendingName, {type: 'text/markdown'}));
  await reading.promise;
  expect(queryClient.isMutating()).toBe(1);
  await screen.getByRole('link', {name: OTHER_ID, exact: true}).click();
  await expect
    .element(screen.getByRole('heading', {name: host.paths.edit(OTHER_ID), exact: true}))
    .toBeVisible();
  releaseRead.resolve();
  await expect.poll(() => queryClient.isMutating()).toBe(0);
  expect(queryClient.getMutationCache().getAll()[0]?.state.status).toBe('success');
  expect(document.querySelector('main h1')?.textContent).toBe(host.paths.edit(OTHER_ID));
});

/*
 * Helpers.
 */

async function prepareShell(
  viewport: {width: number; height: number},
  choice: 'open' | 'closed'
): Promise<void> {
  const previous = localStorage.getItem(SIDEBAR_CHROME.storageKey);
  const previousChoice = document.documentElement.dataset.sidebar;
  const previousViewport = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(async () => {
    if (previous === null) {
      localStorage.removeItem(SIDEBAR_CHROME.storageKey);
    } else {
      localStorage.setItem(SIDEBAR_CHROME.storageKey, previous);
    }
    if (previousChoice === undefined) {
      delete document.documentElement.dataset.sidebar;
    } else {
      document.documentElement.dataset.sidebar = previousChoice;
    }
    await page.viewport(previousViewport.width, previousViewport.height);
  });
  localStorage.setItem(SIDEBAR_CHROME.storageKey, choice);
  document.documentElement.dataset.sidebar = choice;
  await page.viewport(viewport.width, viewport.height);
}

function ShellPage({currentId}: {currentId: string | undefined}) {
  const [host] = useState(() => createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}));
  const [queryClient] = useState(() => new QueryClient());
  return (
    <EditorProvider host={host} queryClient={queryClient}>
      <AppShell currentId={currentId}>
        <PageFrame title="Notebooks" heading={<h1>Notebooks</h1>}>
          <p>The current notebook page.</p>
        </PageFrame>
      </AppShell>
    </EditorProvider>
  );
}

function RoutedPage() {
  const [host] = useState(() => createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}));
  const [queryClient] = useState(() => new QueryClient());
  return (
    <LinkProvider navigate={host.navigate}>
      <EditorProvider host={host} queryClient={queryClient}>
        <RouteBody />
      </EditorProvider>
    </LinkProvider>
  );
}

function RouteBody() {
  const {host} = useEditor();
  return host.usePathname() === '/' ? <HomeRoute /> : <NotebookRoute />;
}

function HomeRoute() {
  return (
    <AppShell currentId={undefined}>
      <PageFrame title="Start" heading={<h1>Start</h1>}>
        <p>Choose a saved notebook.</p>
      </PageFrame>
    </AppShell>
  );
}

function NotebookRoute() {
  return (
    <AppShell currentId="sample">
      <PageFrame title="Saved notebook" heading={<h1>Saved notebook</h1>}>
        <p>The notebook is open.</p>
      </PageFrame>
    </AppShell>
  );
}

function ImportRoute({host, queryClient}: {host: EditorHost; queryClient: QueryClient}) {
  const pathname = host.usePathname();
  const currentId = [SAMPLE_ID, OTHER_ID, IMPORTED_ID].find(id => host.paths.edit(id) === pathname);
  return (
    <LinkProvider navigate={host.navigate}>
      <EditorProvider host={host} queryClient={queryClient}>
        <AppShell currentId={currentId}>
          <PageFrame title="Current notebook" heading={<h1>{pathname}</h1>}>
            <p>The chosen notebook is open.</p>
          </PageFrame>
        </AppShell>
      </EditorProvider>
    </LinkProvider>
  );
}
