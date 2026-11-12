import '#/index.css';
import type {TransactionSpec} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {SAVE_DELAY_MS} from '#/draftSaver.ts';
import {reloadPage} from '#/lib/pageReload.ts';
import {holdTyping} from '#/lib/typingRegion.ts';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import {createFollowedHost, withCellSource} from '#/savedInstall.fixture.ts';
import {SOURCE_INSTALL_USER_EVENT} from '#/signatureHelp.ts';
import type {DraftActionApi} from '#/types/draftActions.ts';
import type {NotebookStore} from '#/types/host.ts';

vi.mock('#/lib/pageReload.ts', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  reloadPage: vi.fn()
}));

/*
 * Constants.
 */

const ID = 'held';
const SANDBOX_ORIGIN = `http://held.localhost:${SANDBOX_PORT}`;

const SOURCES = {
  observations: 'name,count\nmilo,1\nVega,2',
  first: 'export const first = 1;',
  second: 'export const second = 1;'
} as const;

/** The version an agent saves, whose install throws as it reaches `second`. */
const SECOND_B = 'export const second = 2;';

const TEXT = `---
typerion: 1
title: 'Held'
summary: ''
---

\`\`\`csv {#observations}
${SOURCES.observations}
\`\`\`

\`\`\`ts {#first}
${SOURCES.first}
\`\`\`

\`\`\`ts {#second}
${SOURCES.second}
\`\`\`

\`\`\`bibtex {.references}
@book{milo, title = {Orbits}}
\`\`\`
`;

const INSTALL_FAILED = "This page couldn't take in a change made elsewhere. Your edits are saved.";

/** Letters only, since Space or Enter on the focused reload would press it. */
const LETTERS = 'typed';

/** What stays reachable on purpose once typing is held: the alert's own action. The page bar is too. */
const LEFT_REACHABLE = ['Reload page'];

const REACHABLE_SELECTOR = [
  'input:not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[contenteditable="true"]',
  'button:not([disabled])',
  '[role="button"]:not([aria-disabled="true"])',
  '[role="grid"]',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

/*
 * Tests.
 */

test('after an install throws partway, keys reach no cell, title or data cell, and the rebuilt page takes them again', async () => {
  const held = await renderFailingInstall('hold');
  await userEvent.click((await waitForView('second')).contentDOM);
  await held.failInstall();
  await expect.element(page.getByRole('button', {name: 'Reload page'})).toHaveFocus();
  await expect.element(page.getByRole('alert').getByText(INSTALL_FAILED)).toBeVisible();

  const title = page.getByRole('textbox', {name: 'Title', exact: true}).element() as HTMLTextAreaElement;
  const grid = page.getByRole('grid', {name: 'Data of cell observations'}).element() as HTMLElement;
  const first = (await waitForView('first')).contentDOM;
  for (const field of [title, grid, first]) {
    field.focus();
    await userEvent.keyboard(LETTERS);
    expect(document.activeElement).not.toBe(field);
  }
  expect(title.value).toBe('Held');
  expect((await waitForView('first')).state.doc.toString()).toBe(SOURCES.first);
  expect(grid.textContent).not.toContain(LETTERS);

  held.release();
  await expect.element(page.getByRole('button', {name: 'Reload page'})).not.toBeInTheDocument();
  await vi.waitFor(async () => expect(document.activeElement).toBe((await waitForView('second')).contentDOM));
  await userEvent.keyboard(`{ControlOrMeta>}{End}{/ControlOrMeta}${LETTERS}`);
  expect((await waitForView('second')).state.doc.toString()).toBe(`${SECOND_B}${LETTERS}`);
});

test('after an install throws partway, nothing that types or edits is reachable outside the held regions', async () => {
  const held = await renderFailingInstall('hold');
  await userEvent.click((await waitForView('second')).contentDOM);
  await held.failInstall();
  await expect.element(page.getByRole('button', {name: 'Reload page'})).toHaveFocus();

  const regions = [...document.querySelectorAll<HTMLElement>('[inert]')];
  expect(regions.some(region => region.querySelector('[role="grid"]') !== null)).toBe(true);
  expect(regions.some(region => region.querySelector('[aria-label="Title"]') !== null)).toBe(true);
  // Each cell's source and the Sources editor.
  expect(regions.flatMap(region => [...region.querySelectorAll('.cm-content')])).toHaveLength(3);
  const reachable = [...document.querySelectorAll<HTMLElement>(REACHABLE_SELECTOR)].filter(
    element => element.closest('[inert]') === null && element.closest('[data-page-bar]') === null
  );
  expect(reachable.map(element => element.textContent?.trim())).toEqual(LEFT_REACHABLE);
});

test('after an install throws partway, focus outside the notebook stays where it was', async () => {
  const held = await renderFailingInstall('hold');
  await waitForView('second');
  const bar = document.querySelector('[data-page-bar]');
  const control = bar?.querySelector<HTMLElement>('button:not([disabled])');
  if (control === null || control === undefined) {
    throw new Error('The page bar has a control to hold focus.');
  }
  control.focus();
  await held.failInstall();
  await expect.element(page.getByRole('button', {name: 'Reload page'})).toBeVisible();
  expect(document.activeElement).toBe(control);
});

test('a rebuild that gives up leaves the notebook held under the alert, and a reload opens the saved version with the edits', async () => {
  const held = await renderFailingInstall('refuse');
  const first = await waitForView('first');
  await userEvent.click(first.contentDOM);
  await userEvent.keyboard(`{ControlOrMeta>}{End}{/ControlOrMeta}${LETTERS}`);
  await vi.waitFor(
    async () => expect((await held.followed.store.readSaved(ID))?.savedText).toContain(LETTERS),
    {timeout: SAVE_DELAY_MS * 4}
  );
  await userEvent.click((await waitForView('second')).contentDOM);
  const journal = vi.spyOn(held.followed.store, 'journal');

  await held.failInstall();
  await held.rebuildRefused.promise;
  await expect.element(page.getByRole('alert').getByText(INSTALL_FAILED)).toBeVisible();
  expect(page.getByRole('textbox', {name: 'Title', exact: true}).element().closest('[inert]')).not.toBeNull();
  await expect(held.api.save()).rejects.toThrow('This draft is no longer active.');
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('pagehide'));
  expect(journal).not.toHaveBeenCalled();
  await page.getByRole('button', {name: 'Reload page'}).click();
  expect(reloadPage).toHaveBeenCalledTimes(1);

  await held.screen.unmount();
  await render(
    <AppProvider host={held.followed.host} queryClient={new QueryClient()}>
      <DraftPage id={ID} />
    </AppProvider>
  );
  await vi.waitFor(async () =>
    expect((await waitForView('first')).state.doc.toString()).toBe(`${SOURCES.first}${LETTERS}`)
  );
  expect((await waitForView('second')).state.doc.toString()).toBe(SECOND_B);
  await expect.element(page.getByRole('button', {name: 'Keep mine'})).not.toBeInTheDocument();
  const saved = readNotebookFile((await held.followed.store.readSaved(ID))!.savedText).notebook!;
  expect(saved.cells.find(cell => cell.name === 'second')?.source).toBe(SECOND_B);
});

test('a hold over a notebook with no typing region refuses, rather than holding nothing', () => {
  const root = document.createElement('div');
  root.append(document.createElement('textarea'));
  expect(() => holdTyping(root)).toThrow('The notebook has no typing region to hold.');
});

/*
 * Helpers.
 */

/**
 * The draft page on `TEXT`, whose next install throws as it reaches cell `second`. The rebuild after it
 * waits for `release` with `hold`, or is refused with `refuse`.
 * @sideEffect Renders the page and spies on cell `second`'s editor.
 */
async function renderFailingInstall(rebuild: 'hold' | 'refuse') {
  const followed = createFollowedHost({id: ID, text: TEXT, sandboxOrigin: SANDBOX_ORIGIN});
  const reread = createDeferred<void>();
  const isReading = createDeferred<void>();
  const rebuildRefused = createDeferred<void>();
  const arming = {isArmed: false};
  onTestFinished(() => reread.resolve());
  const store: NotebookStore = {
    ...followed.store,
    readSaved: async id => {
      if (!arming.isArmed) {
        return followed.store.readSaved(id);
      }
      arming.isArmed = false;
      isReading.resolve();
      if (rebuild === 'refuse') {
        rebuildRefused.resolve();
        throw new Error('The saved notebook could not be read.');
      }
      await reread.promise;
      return followed.store.readSaved(id);
    }
  };
  const captured: {api: DraftActionApi | undefined} = {api: undefined};
  const host = {
    ...followed.host,
    store,
    slots: {
      draftAction: (api: DraftActionApi) => {
        captured.api = api;
        return {id: 'host-tools', label: 'Host tools', onAction: () => undefined};
      }
    }
  };
  const queryClient = new QueryClient();
  onTestFinished(() => queryClient.clear());
  const screen = await render(
    <AppProvider host={host} queryClient={queryClient}>
      <DraftPage id={ID} />
    </AppProvider>
  );
  await expect.element(page.getByRole('textbox', {name: 'Title', exact: true})).toBeVisible();
  const failInstall = async (): Promise<void> => {
    const second = await waitForView('second');
    const dispatch = second.dispatch.bind(second);
    const failing = vi.spyOn(second, 'dispatch').mockImplementation(((
      ...specs: readonly TransactionSpec[]
    ) => {
      if (specs.some(spec => spec.userEvent === SOURCE_INSTALL_USER_EVENT)) {
        arming.isArmed = true;
        throw new Error('The install failed partway.');
      }
      dispatch(...specs);
    }) as EditorView['dispatch']);
    onTestFinished(() => failing.mockRestore());
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    onTestFinished(() => quiet.mockRestore());
    await followed.saveAsAgent(notebook => withCellSource(notebook, 'second', SECOND_B));
    await isReading.promise;
  };
  return {
    followed: {...followed, store},
    screen,
    failInstall,
    rebuildRefused,
    release: () => reread.resolve(),
    get api(): DraftActionApi {
      if (captured.api === undefined) {
        throw new Error('The host slot has the draft API.');
      }
      return captured.api;
    }
  };
}

async function waitForView(cellName: string): Promise<EditorView> {
  return vi.waitFor(() => {
    const content = document.querySelector<HTMLElement>(
      `.cm-content[aria-label="Source of cell ${cellName}"]`
    );
    const view = content === null ? null : EditorView.findFromDOM(content);
    if (view === null) {
      throw new Error(`No editor for cell ${cellName} yet.`);
    }
    return view;
  });
}
