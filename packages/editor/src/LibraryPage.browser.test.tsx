import '#/index.css';
import {configureStore, createAction} from '@reduxjs/toolkit';
import {readNotebookFile} from '@typerionlabs/format';
import {expect, onTestFinished, test} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {createMemoryHost} from '#/host.fixture.ts';
import {COPY_TEXT, pressEditCopy, renderCopyPage, SANDBOX_ORIGIN} from '#/libraryCopy.fixture.tsx';
import type {EditorHost, LibraryCopyTarget} from '#/types/host.ts';

/*
 * Constants.
 */

const ownerChanged = createAction<'first' | 'next'>('libraryCopyTest/ownerChanged');

/*
 * Tests.
 */

test.each(['supplied', 'default'] as const)(
  'a %s copy target keeps its persisted destination and navigation across an owner change',
  async source => {
    const browser = createBrowserStore();
    const started = createDeferred<void>();
    const release = createDeferred<void>();
    const created = createDeferred<{readonly id: string}>();
    onTestFinished(() => release.resolve());
    const first: EditorHost = {
      ...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}),
      store: {
        ...browser,
        create: async notebook => {
          started.resolve();
          await release.promise;
          const result = await browser.create(notebook);
          created.resolve(result);
          return result;
        }
      }
    };
    const next = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
    const destinations = {first, next};
    const ownership = configureStore({
      reducer: (owner: 'first' | 'next' = 'first', action) =>
        ownerChanged.match(action) ? action.payload : owner
    });
    const fallback = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
    const host: EditorHost =
      source === 'supplied'
        ? fallback
        : {
            ...fallback,
            get store() {
              return destinations[ownership.getState()].store;
            },
            paths: {
              ...fallback.paths,
              get edit() {
                return destinations[ownership.getState()].paths.edit;
              }
            },
            get navigate() {
              return destinations[ownership.getState()].navigate;
            }
          };
    const captureCopyTarget =
      source === 'supplied'
        ? () => {
            const target = destinations[ownership.getState()];
            return {
              store: target.store,
              navigateToCopy: (id: string) => target.navigate(target.paths.edit(id))
            };
          }
        : undefined;
    const screen = await renderCopyPage(host, captureCopyTarget, destinations);

    await pressEditCopy();
    await started.promise;
    ownership.dispatch(ownerChanged('next'));
    release.resolve();
    const {id} = await created.promise;
    onTestFinished(async () => {
      await browser.remove(id);
    });

    const reopened = await createBrowserStore().readSaved(id);
    const notebook = readNotebookFile(reopened?.savedText ?? '').notebook;
    expect(notebook?.title).toBe('Copy of Capture boundary article');
    expect(notebook?.cells).toEqual(readNotebookFile(COPY_TEXT).notebook?.cells);
    await expect.element(screen.getByLabelText('First destination')).toHaveTextContent(first.paths.edit(id));
    await expect.element(screen.getByLabelText('Next destination')).toHaveTextContent('/');
    expect(await next.store.readSaved(id)).toBeUndefined();
  }
);

test('a refused captured creation preserves the existing notebook and navigates nowhere', async () => {
  const browser = createBrowserStore();
  const occupied = await browser.create(readNotebookFile(COPY_TEXT).notebook);
  onTestFinished(async () => {
    await browser.remove(occupied.id);
  });
  const original = await browser.readSaved(occupied.id);
  const first = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const next = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const captureCopyTarget = (): LibraryCopyTarget => ({
    store: {create: notebook => browser.create(notebook, {id: occupied.id})},
    navigateToCopy: id => first.navigate(first.paths.edit(id))
  });
  const screen = await renderCopyPage(next, captureCopyTarget, {first, next});

  await pressEditCopy();

  await expect
    .element(screen.getByText('This browser already has a notebook with this id.', {exact: false}))
    .toHaveAttribute('role', 'alert');
  expect(await browser.readSaved(occupied.id)).toMatchObject({savedText: original?.savedText});
  await expect.element(screen.getByLabelText('First destination')).toHaveTextContent('/');
  await expect.element(screen.getByLabelText('Next destination')).toHaveTextContent('/');
});
