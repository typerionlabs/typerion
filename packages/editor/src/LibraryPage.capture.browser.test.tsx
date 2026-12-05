import '#/index.css';
import {configureStore, createAction} from '@reduxjs/toolkit';
import {readNotebookFile} from '@typerionlabs/format';
import {expect, onTestFinished, test, vi} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {createMemoryHost} from '#/host.fixture.ts';
import {COPY_TEXT, pressEditCopy, renderCopyPage, SANDBOX_ORIGIN} from '#/libraryCopy.fixture.tsx';
import type * as NotebookCopyModule from '#/notebookCopy.ts';
import type {LibraryCopyTarget} from '#/types/host.ts';

/*
 * Constants.
 */

const ownerChanged = createAction<'first' | 'next'>('libraryCopyCaptureTest/ownerChanged');

/*
 * Tests.
 */

// A separate browser module map keeps the first import independent of the other copy cases.
test('a copy captures its destination before the lazy parser resolves across an owner change', async () => {
  const parserRequested = createDeferred<void>();
  const parserReady = createDeferred<void>();
  vi.doMock('#/notebookCopy.ts', async importOriginal => {
    parserRequested.resolve();
    await parserReady.promise;
    return importOriginal<typeof NotebookCopyModule>();
  });
  onTestFinished(() => {
    parserReady.resolve();
    vi.doUnmock('#/notebookCopy.ts');
  });
  const browser = createBrowserStore();
  const created = createDeferred<{readonly id: string}>();
  const create: LibraryCopyTarget['store']['create'] = async notebook => {
    const result = await browser.create(notebook);
    created.resolve(result);
    return result;
  };
  const first = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const next = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const targets: Readonly<Record<'first' | 'next', LibraryCopyTarget>> = {
    first: {store: {...browser, create}, navigateToCopy: id => first.navigate(first.paths.edit(id))},
    next: {store: {...browser, create}, navigateToCopy: id => next.navigate(next.paths.edit(id))}
  };
  const ownership = configureStore({
    reducer: (owner: 'first' | 'next' = 'first', action) =>
      ownerChanged.match(action) ? action.payload : owner
  });
  const screen = await renderCopyPage(
    createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}),
    () => targets[ownership.getState()],
    {first, next}
  );

  await pressEditCopy();
  await parserRequested.promise;
  ownership.dispatch(ownerChanged('next'));
  parserReady.resolve();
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
});
