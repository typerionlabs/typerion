import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import axe from 'axe-core';
import {act, StrictMode} from 'react';
import {hydrateRoot} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import type {RenderResult} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {createMemoryHost, SAMPLE_ID, SAMPLE_OPENING} from '#/host.fixture.ts';
import {OpenNotebookFile} from '#/OpenNotebookFile.tsx';
import type {OtherNotebook} from '#/otherNotebook.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const REFUSAL = 'This host has set aside its remaining notebooks.';

const JUPYTER_TEXT = JSON.stringify({nbformat: 4, nbformat_minor: 5, metadata: {}, cells: []});

/** A file name with markup and Markdown in it, which must show as written. */
const MARKUP_FILE_NAME = '<img src=x onerror="alert(1)"> `stars`.ipynb';

/** A desktop window, where the row has room for the note beside it unless the note takes its own line. */
const WIDE_WIDTH = 1280;

/** The narrowest phone the editor supports. */
const PHONE_WIDTH = 320;

/** Tall enough that the note's height never decides its width. */
const PAGE_HEIGHT = 640;

/** A pointer that hovers and is precise, as a mouse is, which is one that can drag files in. */
const DROP_POINTER = '(hover: hover) and (pointer: fine)';

/*
 * Tests.
 */

test('the home picker shows a known creation refusal as unavailable', async () => {
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const listeners = new Set<() => void>();
  const policy: {refusal: string | undefined} = {refusal: REFUSAL};
  const host: EditorHost = {
    ...memory,
    store: {
      ...memory.store,
      readCreationRefusal: () => policy.refusal,
      subscribe: notify => {
        listeners.add(notify);
        return () => listeners.delete(notify);
      }
    }
  };
  const query = new QueryClient();
  const screen = await render(
    <AppProvider host={host} queryClient={query}>
      <OpenNotebookFile host={host} />
    </AppProvider>
  );

  await expect.element(screen.getByLabelText('Open…', {exact: true})).toBeDisabled();
  await expect.element(screen.getByText(REFUSAL, {exact: true})).toBeVisible();
  policy.refusal = undefined;
  for (const notify of listeners) {
    notify();
  }
  await expect.element(screen.getByLabelText('Open…', {exact: true})).toBeEnabled();
  await expect.element(screen.getByText(REFUSAL, {exact: true})).not.toBeInTheDocument();
});

test('sidebar Open follows the current store and does not open a refused picker', async () => {
  const first = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const second = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const firstListeners = new Set<() => void>();
  const secondListeners = new Set<() => void>();
  const firstPolicy: {refusal: string | undefined} = {refusal: REFUSAL};
  const secondPolicy: {refusal: string | undefined} = {refusal: undefined};
  const firstHost: EditorHost = {
    ...first,
    store: {
      ...first.store,
      readCreationRefusal: () => firstPolicy.refusal,
      subscribe: notify => {
        firstListeners.add(notify);
        return () => firstListeners.delete(notify);
      }
    }
  };
  const secondHost: EditorHost = {
    ...second,
    store: {
      ...second.store,
      readCreationRefusal: () => secondPolicy.refusal,
      subscribe: notify => {
        secondListeners.add(notify);
        return () => secondListeners.delete(notify);
      }
    }
  };
  const nativeClick = vi.spyOn(HTMLInputElement.prototype, 'click');
  onTestFinished(() => nativeClick.mockRestore());
  const query = new QueryClient();
  const screen = await render(
    <AppProvider host={firstHost} queryClient={query}>
      <OpenNotebookFile host={firstHost} presentation="button" />
    </AppProvider>
  );
  const button = screen.getByRole('button', {name: 'Open notebook', exact: true});
  await expect.element(screen.getByText(REFUSAL, {exact: true})).toBeVisible();
  expect((button.element() as HTMLButtonElement).tabIndex).toBeGreaterThanOrEqual(0);
  await expect.element(button).toHaveAttribute('aria-disabled', 'true');
  button.element().focus();
  await expect.element(button).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(nativeClick).not.toHaveBeenCalled();
  const retired = [...firstListeners];

  await screen.rerender(
    <AppProvider host={secondHost} queryClient={query}>
      <OpenNotebookFile host={secondHost} presentation="button" />
    </AppProvider>
  );
  await expect.element(button).not.toHaveAttribute('aria-disabled', 'true');
  expect(firstListeners.size).toBe(0);
  firstPolicy.refusal = 'A retired store refuses creation.';
  for (const notify of retired) {
    notify();
  }
  await expect.element(button).not.toHaveAttribute('aria-disabled', 'true');
  expect(screen.container.textContent).not.toContain(firstPolicy.refusal);

  secondPolicy.refusal = REFUSAL;
  for (const notify of secondListeners) {
    notify();
  }
  await expect.element(button).toHaveAttribute('aria-disabled', 'true');
  await expect.element(screen.getByText(REFUSAL, {exact: true})).toBeVisible();
  secondPolicy.refusal = undefined;
  for (const notify of secondListeners) {
    notify();
  }
  await expect.element(button).not.toHaveAttribute('aria-disabled', 'true');
  await expect.element(screen.getByText(REFUSAL, {exact: true})).not.toBeInTheDocument();
});

test('Open notebook honors a changing creation policy', async () => {
  const store = createBrowserStore();
  const original = await store.create();
  const source = (await store.open(original.id))!.text;
  const before = await store.list();
  const capacity: {refusal: string | undefined} = {refusal: REFUSAL};
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {...memory, store: {...store, readCreationRefusal: () => capacity.refusal}};
  host.navigate(host.paths.edit(original.id));
  onTestFinished(async () => {
    const existingIds = new Set(before.map(item => item.id));
    for (const item of await store.list()) {
      if (!existingIds.has(item.id) || item.id === original.id) {
        await store.remove(item.id);
      }
    }
  });
  const readFile = vi.spyOn(File.prototype, 'text');
  onTestFinished(() => readFile.mockRestore());
  const query = new QueryClient();
  const screen = await render(
    <AppProvider host={host} queryClient={query}>
      <Route host={host} />
    </AppProvider>
  );
  const field = screen.getByRole('button', {name: 'Open…', exact: true});
  const file = new File([SAMPLE_OPENING.text], 'circle.typerion.md', {type: 'text/markdown'});
  await userEvent.upload(field, file);
  await expect.element(screen.getByText(REFUSAL, {exact: true})).toBeVisible();
  expect(readFile).not.toHaveBeenCalled();
  expect(await store.list()).toEqual(before);
  expect((await store.open(original.id))?.text).toBe(source);
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(original.id)})).toBeVisible();
  capacity.refusal = undefined;
  const availableHost = {...host};
  await screen.rerender(
    <AppProvider host={availableHost} queryClient={query}>
      <Route host={availableHost} />
    </AppProvider>
  );
  await expect.element(field).toBeEnabled();
  await userEvent.upload(field, file);
  await expect
    .poll(async () => (await store.list()).some(item => !before.some(previous => previous.id === item.id)))
    .toBe(true);
  const created = (await store.list()).find(item => !before.some(previous => previous.id === item.id));
  if (created === undefined) {
    throw new Error('The accepted import did not keep its notebook.');
  }
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(created.id)})).toBeVisible();
  const imported = await store.open(created.id);
  if (imported === undefined) {
    throw new Error('The imported notebook did not reopen from its store.');
  }
  expect(readNotebookFile(imported.text).notebook).toEqual(readNotebookFile(SAMPLE_OPENING.text).notebook);
  expect((await store.open(original.id))?.text).toBe(source);
});

test('a changing refusal does not discard an import error', async () => {
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const listeners = new Set<() => void>();
  const policy: {refusal: string | undefined} = {refusal: undefined};
  const failure = new Error('Storage could not keep the notebook.');
  const host: EditorHost = {
    ...memory,
    store: {
      ...memory.store,
      create: async () => {
        throw failure;
      },
      readCreationRefusal: () => policy.refusal,
      subscribe: notify => {
        listeners.add(notify);
        return () => listeners.delete(notify);
      }
    }
  };
  const query = new QueryClient();
  const screen = await render(
    <AppProvider host={host} queryClient={query}>
      <OpenNotebookFile host={host} />
    </AppProvider>
  );
  const file = new File([SAMPLE_OPENING.text], 'draft.typerion.md', {type: 'text/markdown'});
  await userEvent.upload(screen.getByRole('button', {name: 'Open…', exact: true}), file);
  const alert = screen.getByRole('alert');
  await expect.poll(() => alert.element().textContent).toContain(failure.message);
  const failureText = alert.element().textContent!;
  policy.refusal = REFUSAL;
  for (const notify of listeners) {
    notify();
  }
  await expect.element(screen.getByText(REFUSAL, {exact: true})).toBeVisible();
  policy.refusal = undefined;
  for (const notify of listeners) {
    notify();
  }
  await expect.element(screen.getByRole('alert')).toHaveTextContent(failureText);
});

test('Open notebook rechecks creation policy after reading the selected file', async () => {
  const store = createBrowserStore();
  const before = await store.list();
  const original = await store.create();
  const source = (await store.open(original.id))!.text;
  const kept = await store.list();
  const capacity: {refusal: string | undefined} = {refusal: undefined};
  const listeners = new Set<() => void>();
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...memory,
    store: {
      ...store,
      readCreationRefusal: () => capacity.refusal,
      subscribe: notify => {
        listeners.add(notify);
        const unsubscribe = store.subscribe(notify);
        return () => {
          listeners.delete(notify);
          unsubscribe();
        };
      }
    }
  };
  const query = new QueryClient();
  host.navigate(host.paths.edit(original.id));
  const fileName = 'policy-change.typerion.md';
  const held = holdFileText(fileName);
  onTestFinished(async () => {
    held.release();
    await waitForMutations(query);
    held.restore();
    const existingIds = new Set(before.map(item => item.id));
    for (const item of await store.list()) {
      if (!existingIds.has(item.id)) {
        await store.remove(item.id);
      }
    }
  });
  const screen = await render(
    <AppProvider host={host} queryClient={query}>
      <Route host={host} />
    </AppProvider>
  );
  const file = new File([SAMPLE_OPENING.text], fileName, {type: 'text/markdown'});
  await userEvent.upload(screen.getByRole('button', {name: 'Open…', exact: true}), file);
  await vi.waitFor(() => expect(held.started()).toBe(true));
  capacity.refusal = REFUSAL;
  held.release();
  const alert = screen.getByRole('alert');
  await expect.element(alert).toBeVisible();
  expect(alert.element().textContent).toContain(REFUSAL);
  expect(await store.list()).toEqual(kept);
  expect((await store.open(original.id))?.text).toBe(source);
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(original.id)})).toBeVisible();
  capacity.refusal = undefined;
  for (const notify of listeners) {
    notify();
  }
  await expect.element(alert).not.toBeInTheDocument();
});

test('a pending Open notebook import cannot navigate a successor host', async () => {
  const store = createBrowserStore();
  const before = await store.list();
  const original = await store.create();
  const source = (await store.open(original.id))!.text;
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {...memory, store};
  const successor = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const successorBefore = await successor.store.list();
  const successorSource = (await successor.store.open(SAMPLE_ID))!.text;
  const query = new QueryClient();
  host.navigate(host.paths.edit(original.id));
  successor.navigate(successor.paths.edit(SAMPLE_ID));
  const fileName = 'retired-host.typerion.md';
  const held = holdFileText(fileName);
  onTestFinished(async () => {
    held.release();
    await waitForMutations(query);
    held.restore();
    const existingIds = new Set(before.map(item => item.id));
    for (const item of await store.list()) {
      if (!existingIds.has(item.id)) {
        await store.remove(item.id);
      }
    }
  });
  const screen = await render(
    <AppProvider host={host} queryClient={query}>
      <Route host={host} />
    </AppProvider>
  );
  const file = new File([SAMPLE_OPENING.text], fileName, {type: 'text/markdown'});
  await userEvent.upload(screen.getByRole('button', {name: 'Open…', exact: true}), file);
  await vi.waitFor(() => expect(held.started()).toBe(true));
  await screen.rerender(
    <AppProvider host={successor} queryClient={query}>
      <Route host={successor} />
    </AppProvider>
  );
  await expect.element(screen.getByRole('heading', {name: successor.paths.edit(SAMPLE_ID)})).toBeVisible();
  held.release();
  await vi.waitFor(() =>
    expect(
      query
        .getMutationCache()
        .getAll()
        .some(mutation => mutation.state.status === 'success')
    ).toBe(true)
  );
  const after = await store.list();
  const created = after.find(
    item => item.id !== original.id && !before.some(previous => previous.id === item.id)
  );
  expect(created).toBeDefined();
  expect((await store.open(created!.id))?.text).toContain('export const area = Math.PI * radius ** 2;');
  expect((await store.open(original.id))?.text).toBe(source);
  expect(await successor.store.list()).toEqual(successorBefore);
  expect((await successor.store.open(SAMPLE_ID))?.text).toBe(successorSource);
  await expect.element(screen.getByRole('heading', {name: successor.paths.edit(SAMPLE_ID)})).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'Open…', exact: true})).toBeEnabled();
});

test('a pending Open notebook import cannot navigate a later visit to the same route', async () => {
  const store = createBrowserStore();
  const before = await store.list();
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {...memory, store};
  const query = new QueryClient();
  const firstRoute = '/route-a';
  const otherRoute = '/route-b';
  host.navigate(firstRoute);
  const fileName = 'retired-route.typerion.md';
  const held = holdFileText(fileName);
  onTestFinished(async () => {
    held.release();
    await waitForMutations(query);
    held.restore();
    const existingIds = new Set(before.map(item => item.id));
    for (const item of await store.list()) {
      if (!existingIds.has(item.id)) {
        await store.remove(item.id);
      }
    }
  });
  const screen = await render(
    <AppProvider host={host} queryClient={query}>
      <Route host={host} />
    </AppProvider>
  );
  const file = new File([SAMPLE_OPENING.text], fileName, {type: 'text/markdown'});
  await userEvent.upload(screen.getByRole('button', {name: 'Open…', exact: true}), file);
  await vi.waitFor(() => expect(held.started()).toBe(true));
  host.navigate(otherRoute);
  await expect.element(screen.getByRole('heading', {name: otherRoute, exact: true})).toBeVisible();
  host.navigate(firstRoute);
  await expect.element(screen.getByRole('heading', {name: firstRoute, exact: true})).toBeVisible();
  held.release();
  await waitForMutations(query);

  const after = await store.list();
  const created = after.filter(item => !before.some(previous => previous.id === item.id));
  expect(created).toHaveLength(1);
  const imported = await store.open(created[0]!.id);
  expect(imported).toBeDefined();
  expect(readNotebookFile(imported!.text).notebook).toEqual(readNotebookFile(SAMPLE_OPENING.text).notebook);
  await expect.element(screen.getByRole('heading', {name: firstRoute, exact: true})).toBeVisible();

  const nextFile = new File([SAMPLE_OPENING.text], 'current-route.typerion.md', {type: 'text/markdown'});
  await userEvent.upload(screen.getByRole('button', {name: 'Open…', exact: true}), nextFile);
  await vi.waitFor(() =>
    expect(
      query
        .getMutationCache()
        .getAll()
        .filter(mutation => mutation.state.status === 'success')
    ).toHaveLength(2)
  );
  const final = await store.list();
  const next = final.filter(item => !after.some(previous => previous.id === item.id));
  expect(next).toHaveLength(1);
  const nextImported = await store.open(next[0]!.id);
  expect(nextImported).toBeDefined();
  expect(readNotebookFile(nextImported!.text).notebook).toEqual(
    readNotebookFile(SAMPLE_OPENING.text).notebook
  );
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(next[0]!.id)})).toBeVisible();
});

test('a notebook chosen before the page hydrates says it is opening and opens once', async () => {
  const store = createBrowserStore();
  const before = await store.list();
  const host: EditorHost = {...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}), store};
  const query = new QueryClient();
  const fileName = 'early.typerion.md';
  const held = holdFileText(fileName);
  // The app hydrates in StrictMode, which runs each effect twice on mount, as a remount would.
  const app = (
    <StrictMode>
      <AppProvider host={host} queryClient={query}>
        <Route host={host} />
      </AppProvider>
    </StrictMode>
  );
  const container = document.createElement('div');
  container.innerHTML = renderToString(app);
  document.body.append(container);
  const roots: {unmount: () => void}[] = [];
  onTestFinished(async () => {
    held.release();
    await waitForMutations(query);
    held.restore();
    await act(async () => {
      for (const root of roots) {
        root.unmount();
      }
    });
    container.remove();
    for (const item of await store.list()) {
      if (!before.some(earlier => earlier.id === item.id)) {
        await store.remove(item.id);
      }
    }
  });
  const picker = container.querySelector<HTMLInputElement>('input[type="file"]');

  await userEvent.upload(
    page.elementLocator(picker!),
    new File([SAMPLE_OPENING.text], fileName, {type: 'text/markdown'})
  );
  roots.push(await act(async () => hydrateRoot(container, app)));

  await expect.element(page.getByRole('status')).toHaveTextContent(`Opening ${fileName}…`);
  held.release();
  await waitForMutations(query);
  expect((await store.list()).length).toBe(before.length + 1);
});

test('a Jupyter notebook says how to convert it in place of opening, and creates no draft', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const before = await host.store.list();
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <Route host={host} />
    </AppProvider>
  );
  const route = screen.getByRole('heading', {level: 1}).element().textContent;

  await chooseFile(screen, new File([JUPYTER_TEXT], 'stars.ipynb', {type: 'application/x-ipynb+json'}));

  const note = screen.getByRole('group', {name: 'Convert stars.ipynb', exact: true});
  await expect.element(note).toBeVisible();
  expect(readParagraphs(note.element())).toEqual([
    'stars.ipynb is a Jupyter notebook. Your agent can convert it into a Typerion notebook. Give it this prompt:',
    writeExpectedPrompt('stars.ipynb')
  ]);
  expect((await axe.run(note.element())).violations).toEqual([]);
  expect(await host.store.list()).toEqual(before);
  await expect.element(screen.getByRole('heading', {level: 1})).toHaveTextContent(route!);
  await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
});

test('Copy prompt copies the prompt from the keyboard and says so politely', async () => {
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  onTestFinished(() => writeText.mockRestore());
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <OpenNotebookFile host={host} />
    </AppProvider>
  );
  await chooseFile(screen, new File([JUPYTER_TEXT], 'stars.ipynb'));
  const copy = screen.getByRole('button', {name: 'Copy prompt', exact: true});
  const status = screen.getByRole('status');
  await expect.element(status).toBeEmptyDOMElement();

  copy.element().focus();
  await userEvent.keyboard('{Enter}');

  expect(writeText).toHaveBeenCalledExactlyOnceWith(writeExpectedPrompt('stars.ipynb'));
  await expect.element(status).toHaveTextContent('Prompt copied');
});

test("a host's convert prompt takes the place of the file prompt", async () => {
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const convertPrompt = vi.fn(
    (other: OtherNotebook, origin: string) => `Convert ${other.fileName} and keep it at ${origin}/notebooks.`
  );
  const host: EditorHost = {...base, slots: {convertPrompt}};
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <OpenNotebookFile host={host} />
    </AppProvider>
  );

  await chooseFile(screen, new File([JUPYTER_TEXT], 'stars.ipynb'));

  const note = screen.getByRole('group', {name: 'Convert stars.ipynb', exact: true});
  await expect.element(note).toBeVisible();
  expect(readParagraphs(note.element())[1]).toBe(
    `Convert stars.ipynb and keep it at ${window.location.origin}/notebooks.`
  );
  expect(convertPrompt).toHaveBeenCalledWith(
    {kind: 'jupyter', fileName: 'stars.ipynb'},
    window.location.origin
  );
});

test('a file name with markup shows as written in the note and the prompt', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <OpenNotebookFile host={host} />
    </AppProvider>
  );

  await chooseFile(screen, new File([JUPYTER_TEXT], MARKUP_FILE_NAME));

  const note = screen.getByRole('group', {name: `Convert ${MARKUP_FILE_NAME}`, exact: true});
  await expect.element(note).toBeVisible();
  expect(note.element().querySelector('img')).toBeNull();
  expect(readParagraphs(note.element())).toEqual([
    `${MARKUP_FILE_NAME} is a Jupyter notebook. Your agent can convert it into a Typerion notebook. Give it this prompt:`,
    writeExpectedPrompt(MARKUP_FILE_NAME)
  ]);
});

test('a Python file that is no notebook says so, and replaces the note of an earlier choice', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const before = await host.store.list();
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <OpenNotebookFile host={host} />
    </AppProvider>
  );
  await chooseFile(screen, new File([JUPYTER_TEXT], 'stars.ipynb'));
  await expect.element(screen.getByRole('group', {name: 'Convert stars.ipynb'})).toBeVisible();

  await chooseFile(screen, new File(['print("stars")\n'], 'stars.py', {type: 'text/x-python'}));

  const alert = screen.getByRole('alert');
  await expect.element(alert).toBeVisible();
  expect(alert.element().textContent).toBe("stars.py isn't a Typerion, Jupyter or marimo notebook.");
  await expect.element(screen.getByRole('group', {name: 'Convert stars.ipynb'})).not.toBeInTheDocument();
  expect(await host.store.list()).toEqual(before);
});

test("the sidebar's Open notebook shows the note too", async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <OpenNotebookFile host={host} presentation="button" />
    </AppProvider>
  );
  const picker = screen.container.querySelector<HTMLInputElement>('input[type="file"]');

  await userEvent.upload(page.elementLocator(picker!), new File([JUPYTER_TEXT], 'stars.ipynb'));

  await expect.element(screen.getByRole('group', {name: 'Convert stars.ipynb'})).toBeVisible();
});

test('the note takes a line of its own under the row, and fits a phone with its long address', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <OpenNotebookFile host={host} />
    </AppProvider>
  );
  await chooseFile(screen, new File([JUPYTER_TEXT], 'stars.ipynb'));
  const note = screen.getByRole('group', {name: 'Convert stars.ipynb', exact: true});
  await expect.element(note).toBeVisible();
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));

  await page.viewport(WIDE_WIDTH, PAGE_HEIGHT);
  const newNotebook = screen.getByRole('button', {name: 'New notebook', exact: true}).element();
  await expect
    .poll(() => note.element().getBoundingClientRect().top - newNotebook.getBoundingClientRect().bottom)
    .toBeGreaterThanOrEqual(0);

  await page.viewport(PHONE_WIDTH, PAGE_HEIGHT);
  await expect.poll(() => computeWidestOverflow(note.element())).toBeLessThanOrEqual(0);
});

test('a notebook dropped anywhere on the page opens as a new draft', async () => {
  const store = createBrowserStore();
  const before = await store.list();
  onTestFinished(async () => {
    for (const item of await store.list()) {
      if (!before.some(earlier => earlier.id === item.id)) {
        await store.remove(item.id);
      }
    }
  });
  const host: EditorHost = {...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}), store};
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <Route host={host} />
    </AppProvider>
  );

  dropOnPage(new File([SAMPLE_OPENING.text], 'dropped.typerion.md', {type: 'text/markdown'}));

  await expect.poll(async () => (await store.list()).length).toBe(before.length + 1);
  const draft = (await store.list()).find(item => !before.some(earlier => earlier.id === item.id));
  await expect
    .element(screen.getByRole('heading', {name: host.paths.edit(draft!.id), exact: true}))
    .toBeVisible();
});

test('a dropped file that isn’t a notebook says why under the row, and opens nothing', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <OpenNotebookFile host={host} />
    </AppProvider>
  );

  const before = await host.store.list();

  dropOnPage(new File(['Just a shopping list.'], 'list.txt', {type: 'text/plain'}));

  const alert = screen.getByRole('alert');
  await expect.element(alert).toBeVisible();
  expect(alert.element().textContent).toMatch(/^Couldn’t open list\.txt: line \d+: /);
  expect(await host.store.list()).toEqual(before);
});

test('the drop hint shows only where a pointer can drag files', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <OpenNotebookFile host={host} />
    </AppProvider>
  );
  const hint = screen.getByText('or drop a .typerion.md file anywhere on this page.');
  const canDrop = window.matchMedia(DROP_POINTER).matches;

  expect(getComputedStyle(hint.element()).display !== 'none').toBe(canDrop);
});

/*
 * Helpers.
 */

/** @sideEffect Holds one real file read so a host change can precede its creation. */
function holdFileText(name: string) {
  const gate = createDeferred<void>();
  const state: {file: File | undefined; started: boolean} = {file: undefined, started: false};
  const spy = vi.spyOn(File.prototype, 'text').mockImplementation(async function (this: File) {
    const text = await Blob.prototype.text.call(this);
    if (this.name === name && (state.file === undefined || state.file === this)) {
      state.file = this;
      state.started = true;
      await gate.promise;
    }
    return text;
  });
  return {started: () => state.started, release: () => gate.resolve(), restore: () => spy.mockRestore()};
}

/** @sideEffect Observes native mutation completion before cleaning up the notebooks it created. */
async function waitForMutations(query: QueryClient): Promise<void> {
  const cache = query.getMutationCache();
  if (!cache.getAll().some(mutation => mutation.state.status === 'pending')) {
    return;
  }
  const settled = createDeferred<void>();
  const unsubscribe = cache.subscribe(() => {
    if (!cache.getAll().some(mutation => mutation.state.status === 'pending')) {
      unsubscribe();
      settled.resolve();
    }
  });
  await settled.promise;
}

function Route({host}: {host: EditorHost}) {
  const pathname = host.usePathname();
  return (
    <>
      <h1>{pathname}</h1>
      <OpenNotebookFile host={host} />
    </>
  );
}

/** The approved prompt, written out here so a change to its words fails a test. */
function writeExpectedPrompt(fileName: string): string {
  return `Convert my Jupyter notebook ${fileName} into a Typerion notebook. Read ${window.location.origin}/guide/converting.md first and follow it. Save it as a .typerion.md file I can open here, and tell me anything that couldn't come across.`;
}

/** How far the widest of the note's paragraphs runs past the note, or less than 0 when all fit. */
function computeWidestOverflow(note: Element): number {
  const noteWidth = note.getBoundingClientRect().width;
  return Math.max(...[...note.querySelectorAll('p')].map(paragraph => paragraph.scrollWidth - noteWidth));
}

function readParagraphs(element: Element): readonly (string | null)[] {
  return [...element.querySelectorAll('p')].map(paragraph => paragraph.textContent);
}

/** @sideEffect Chooses `file` through the row's Open…. */
async function chooseFile(screen: RenderResult, file: File): Promise<void> {
  await userEvent.upload(screen.getByRole('button', {name: 'Open…', exact: true}), file);
}

/** @sideEffect Drops `file` on the page's body, as a file manager's drag does. */
function dropOnPage(file: File): void {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  for (const type of ['dragenter', 'dragover', 'drop']) {
    document.body.dispatchEvent(
      new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer: transfer})
    );
  }
}
