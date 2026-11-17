import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {SidePanel} from '@typerionlabs/ui';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import type {DraftPanelProps} from '#/types/draftActions.ts';
import {resizeViewport} from '#/viewport.fixture.ts';

/*
 * Constants.
 */

const ID = 'dependencies';
const TEXT = `---
typerion: 1
title: Package pins
---

\`\`\`ts {#answer}
export const answer = 42;
\`\`\`

\`\`\`toml {.lock}
[npm]
idle = "1.2.0"
\`\`\`
`;
const CHECK_MS = 30_000;

/** A phone's width, where a panel is a sheet and the notebooks are a drawer. */
const NARROW_PX = 390;

/*
 * Tests.
 */

test('a host without slots gets the panel, Escape returns focus, and only Remove changes its saved pin', async () => {
  const {screen, host} = await openPanelDraft('core');
  const button = screen.getByRole('button', {name: 'Dependencies, 1 unused'});
  await expect.element(button, {timeout: CHECK_MS}).toBeVisible();
  await button.click();
  const panel = screen.getByRole('region', {name: 'Dependencies', exact: true});
  await expect.element(panel.getByRole('heading', {name: 'Dependencies', exact: true})).toHaveFocus();
  await expect.element(panel.getByText('Not imported by any cell', {exact: false})).toBeVisible();
  expect((await host.store.readSaved(ID))?.text).toContain('idle = "1.2.0"');
  await userEvent.keyboard('{Escape}');
  await expect.element(panel).not.toBeInTheDocument();
  await expect.element(button).toHaveFocus();
  await button.click();
  await panel.getByRole('button', {name: 'Remove idle'}).click();
  await expect.element(panel.getByRole('listitem')).not.toBeInTheDocument();
  await expect.element(panel.getByRole('heading', {name: 'Dependencies', exact: true})).toHaveFocus();
  await vi.waitFor(async () => expect((await host.store.readSaved(ID))?.text).not.toContain('idle ='), {
    timeout: CHECK_MS
  });
  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('button', {name: 'Dependencies', exact: true})).toHaveFocus();
});

test('the core and host panels open one at a time and keep the active opener', async () => {
  const {screen} = await openPanelDraft('host');
  const button = screen.getByRole('button', {name: /^Dependencies/});
  await button.click();
  await expect.element(screen.getByRole('region', {name: 'Dependencies', exact: true})).toBeVisible();
  const tools = screen.getByRole('button', {name: 'Tools', exact: true});
  await tools.click();
  await expect
    .element(screen.getByRole('region', {name: 'Dependencies', exact: true}))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole('heading', {name: 'Notebook tools'})).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await expect.element(tools).toHaveFocus();
  await button.click();
  await expect.element(screen.getByRole('heading', {name: 'Dependencies', exact: true})).toHaveFocus();
});

test('on a narrow window the notebooks drawer closes the panel’s sheet, so the two never stack', async () => {
  const {screen} = await openPanelDraft('core');
  await resizeViewport(NARROW_PX);
  const direct = page.getByRole('button', {name: /^Dependencies/});
  if (direct.query() === null) {
    await userEvent.click(page.getByRole('button', {name: 'More actions', exact: true}));
    await userEvent.click(page.getByRole('menuitem', {name: /^Dependencies/}));
  } else {
    await userEvent.click(direct);
  }
  const sheet = screen.getByRole('dialog', {name: 'Dependencies'});
  await expect.element(sheet).toBeVisible();

  await userEvent.keyboard('{ControlOrMeta>}b{/ControlOrMeta}');

  await expect.element(screen.getByRole('dialog', {name: 'Your notebooks'})).toBeVisible();
  await expect.element(sheet).not.toBeInTheDocument();
});

test('Cancel restores version focus and a preview cannot overwrite edits made after its check', async () => {
  const fetchFile = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('data.jsdelivr.com')) {
      return Promise.resolve(Response.json({versions: [{version: '1.2.0'}, {version: '1.1.0'}]}));
    }
    return fetchFile(input, init);
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const {screen, host} = await openPanelDraft('core');
  await screen.getByRole('button', {name: 'Dependencies, 1 unused'}).click();
  const pinned = screen.getByRole('button', {name: 'idle, pinned to 1.2.0. Change version'});
  await pinned.click();
  const chooser = screen.getByRole('group', {name: 'Version of idle'});
  await userEvent.selectOptions(chooser.getByRole('combobox', {name: 'Version'}), '1.1.0');
  await expect.element(chooser.getByText('No cell gains an error.'), {timeout: CHECK_MS}).toBeVisible();
  await chooser.getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect.element(pinned).toHaveFocus();
  await pinned.click();
  await userEvent.selectOptions(chooser.getByRole('combobox', {name: 'Version'}), '1.1.0');
  await expect.element(chooser.getByText('No cell gains an error.'), {timeout: CHECK_MS}).toBeVisible();
  await screen.getByRole('textbox', {name: 'Title'}).fill('Changed after preview');
  await chooser.getByRole('button', {name: 'Use 1.1.0'}).click();
  await expect.element(chooser.getByRole('alert')).toBeVisible();
  await vi.waitFor(
    async () => {
      const text = (await host.store.readSaved(ID))?.text;
      expect(text).toContain('Changed after preview');
      expect(text).toContain('idle = "1.2.0"');
    },
    {timeout: CHECK_MS}
  );
});

test('Find and Cancel leave the lock alone, Pin preserves newer edits, and an existing pin cannot be overwritten', async () => {
  const fetchFile = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('data.jsdelivr.com')) {
      return Promise.resolve(Response.json({versions: [{version: '2.0.0'}, {version: '1.0.0'}]}));
    }
    return fetchFile(input, init);
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const {screen, host} = await openPanelDraft('core');
  await screen.getByRole('button', {name: 'Dependencies, 1 unused'}).click();
  const add = screen.getByRole('button', {name: 'Add a TypeScript package'});
  await add.click();
  const form = screen.getByRole('form', {name: 'Add a package'});
  await expect.element(form.getByRole('textbox', {name: 'Name'})).toHaveFocus();
  await form.getByRole('textbox', {name: 'Name'}).fill('fresh');
  await form.getByRole('button', {name: 'Find', exact: true}).click();
  await expect.element(form.getByRole('button', {name: 'Pin fresh'})).toBeVisible();
  expect((await host.store.readSaved(ID))?.text).not.toContain('fresh =');
  await form.getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect.element(add).toHaveFocus();
  await add.click();
  await form.getByRole('textbox', {name: 'Name'}).fill('fresh');
  await form.getByRole('button', {name: 'Find', exact: true}).click();
  await userEvent.selectOptions(form.getByRole('combobox', {name: 'Version'}), '1.0.0');
  await screen.getByRole('textbox', {name: 'Title'}).fill('Changed during lookup');
  await form.getByRole('button', {name: 'Pin fresh'}).click();
  await expect.element(add).toHaveFocus();
  await vi.waitFor(
    async () => {
      const text = (await host.store.readSaved(ID))?.text;
      expect(text).toContain('Changed during lookup');
      expect(text).toContain('fresh = "1.0.0"');
      expect(text).toContain('idle = "1.2.0"');
    },
    {timeout: CHECK_MS}
  );
  await add.click();
  await form.getByRole('textbox', {name: 'Name'}).fill('fresh');
  await form.getByRole('button', {name: 'Find', exact: true}).click();
  await form.getByRole('button', {name: 'Pin fresh'}).click();
  await expect.element(form.getByRole('alert')).toBeVisible();
  expect((await host.store.readSaved(ID))?.text).toContain('fresh = "1.0.0"');
});

/*
 * Helpers.
 */

/** @sideEffect Renders the real draft with an unused pin that needs no registry access. */
async function openPanelDraft(mode: 'core' | 'host') {
  await resizeViewport(1700);
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1', notebooks: {[ID]: TEXT}});
  const slots =
    mode === 'core'
      ? undefined
      : {
          draftAction: (_api: DraftPanelProps['api'], open: () => void) => ({
            id: 'tools',
            label: 'Tools',
            onAction: open
          }),
          draftPanel: ToolsPanel
        };
  const host = {...base, slots};
  host.navigate(host.paths.edit(ID));
  const queryClient = new QueryClient();
  const screen = await render(
    <AppProvider host={host} queryClient={queryClient}>
      <AppShell currentId={ID}>
        <DraftPage id={ID} />
      </AppShell>
    </AppProvider>
  );
  onTestFinished(async () => {
    await screen.unmount();
    queryClient.clear();
  });
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toBeVisible();
  return {screen, host};
}

function ToolsPanel({isOpen, onClose}: DraftPanelProps) {
  return (
    <SidePanel title="Notebook tools" isOpen={isOpen} onClose={onClose}>
      <p>Tools</p>
    </SidePanel>
  );
}
