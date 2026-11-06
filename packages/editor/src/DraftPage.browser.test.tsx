import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {StrictMode} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {createClosedPageStore} from '#/browserStore.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {SAVE_DELAY_MS} from '#/draftSaver.ts';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost, OTHER_ID, SAMPLE_ID} from '#/host.fixture.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

/** Another site than the test page's, which no server answers, since these tests never run a cell. */
const SANDBOX_ORIGIN = 'http://sandbox.localhost:1';

/*
 * Tests.
 */

test('moving between notebooks and back saves each edit to its own notebook, with no false conflict', async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const queryClient = new QueryClient();
  const screen = await render(<Page host={host} queryClient={queryClient} id={SAMPLE_ID} />);
  await typeAtEnd('Source of cell area', ' // sample edit');
  await vi.waitFor(async () => expect((await host.store.open(SAMPLE_ID))?.text).toContain('sample edit'), {
    timeout: SAVE_DELAY_MS * 4
  });

  await screen.rerender(<Page host={host} queryClient={queryClient} id={OTHER_ID} />);
  await typeAtEnd('Source of cell other', ' // other edit');
  await vi.waitFor(async () => expect((await host.store.open(OTHER_ID))?.text).toContain('other edit'), {
    timeout: SAVE_DELAY_MS * 4
  });
  expect((await host.store.open(SAMPLE_ID))?.text).not.toContain('other');

  await screen.rerender(<Page host={host} queryClient={queryClient} id={SAMPLE_ID} />);
  await vi.waitFor(() =>
    expect(document.querySelector('.cm-content[aria-label="Source of cell area"]')?.textContent).toContain(
      'sample edit'
    )
  );
  expect(screen.container.querySelector('[role="alert"]')).toBeNull();
});

test('a page going out of sight journals its latest edit, before typing rests', async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const journal = vi.spyOn(host.store, 'journal');
  await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  await typeAtEnd('Source of cell other', ' // typed');

  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));

  expect(journal).toHaveBeenCalledWith(OTHER_ID, expect.stringContaining('// typed'), '1');
});

test("a notebook another tab saved over a closed tab's edits opens asking which to keep, and saves nothing", async () => {
  const savingTab = createBrowserStore();
  const {id} = await savingTab.create();
  const opened = await savingTab.open(id);
  createClosedPageStore().journal(id, opened!.text.replace('```ts', '```ts\n// closed tab'), opened!.version);
  await savingTab.save(id, `${opened!.text}\n`, opened!.version);
  const host = {...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store: createBrowserStore()};
  const save = vi.spyOn(host.store, 'save');

  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={id} />);

  await expect.element(screen.getByRole('button', {name: 'Keep mine'})).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'Take theirs'})).toBeVisible();
  await new Promise(resolve => setTimeout(resolve, SAVE_DELAY_MS * 2));
  expect(save).not.toHaveBeenCalled();
  expect((await savingTab.open(id))?.savedText).toBe(`${opened!.text}\n`);
  await savingTab.remove(id);
});

test('a notebook that is not here says so, with a way home', async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});

  const screen = await render(<Page host={host} queryClient={new QueryClient()} id="missing" />);

  await expect.element(screen.getByRole('heading', {name: 'This notebook isn’t here'})).toBeVisible();
  await expect.element(screen.getByRole('link', {name: 'Go home'})).toHaveAttribute('href', '/');
});

test('a page whose effects React closes and reopens, as strict mode does, still says where its saves stand', async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  vi.spyOn(host.store, 'save').mockRejectedValue(new Error('Storage is down.'));
  const screen = await render(
    <StrictMode>
      <Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />
    </StrictMode>
  );

  await typeAtEnd('Source of cell other', ' // typed');

  await expect
    .element(screen.getByRole('alert').filter({hasText: 'Storage is down.'}), {timeout: SAVE_DELAY_MS * 4})
    .toBeVisible();
});

/*
 * Components.
 */

function Page({host, queryClient, id}: {host: EditorHost; queryClient: QueryClient; id: string}) {
  return (
    <EditorProvider host={host} queryClient={queryClient}>
      <DraftPage id={id} />
    </EditorProvider>
  );
}

/*
 * Helpers.
 */

/**
 * Types `text` at the end of the editor labelled `label`, once CodeMirror has replaced its stand-in.
 * @sideEffect Moves focus and types.
 */
async function typeAtEnd(label: string, text: string): Promise<void> {
  const editor = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>(`.cm-content[aria-label="${label}"]`);
    if (found === null) {
      throw new Error(`No editor labelled ${label} yet.`);
    }
    return found;
  });
  await userEvent.click(editor);
  await userEvent.keyboard('{Control>}{End}{/Control}');
  await userEvent.keyboard(text);
}
