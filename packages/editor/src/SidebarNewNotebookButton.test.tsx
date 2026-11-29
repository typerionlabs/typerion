import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {AppProvider} from '#/AppProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {SidebarNewNotebookButton} from '#/SidebarNewNotebookButton.tsx';
import {StoreRefusal} from '#/storeRefusal.ts';

/*
 * Constants.
 */

const REFUSED_STORAGE = 'This browser refuses to keep notebooks, as a private window may.';
const STORAGE_FULL = "This browser's storage is full.";
const LIST_PROBLEM_ID = 'list-problem';

/*
 * Tests.
 */

test('New notebook answers a refusal the list already shows aloud, without showing it twice', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  vi.spyOn(host.store, 'create').mockRejectedValue(new StoreRefusal(REFUSED_STORAGE));
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <SidebarNewNotebookButton
        creationProblemId="creation-problem"
        listProblems={[{message: REFUSED_STORAGE, id: LIST_PROBLEM_ID}]}
      />
      <p id={LIST_PROBLEM_ID} role="alert">
        {REFUSED_STORAGE}
      </p>
    </AppProvider>
  );
  const newNotebook = screen.getByRole('button', {name: 'New notebook', exact: true});
  await newNotebook.click();
  await expect.element(newNotebook).toHaveAccessibleDescription(REFUSED_STORAGE);
  await expect.poll(() => readAnnouncements().filter(entry => entry === REFUSED_STORAGE)).toHaveLength(1);
  expect(screen.getByRole('alert').elements()).toHaveLength(1);
});

test('New notebook shows a failure the list does not, under itself', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  vi.spyOn(host.store, 'create').mockRejectedValue(new StoreRefusal(STORAGE_FULL));
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <SidebarNewNotebookButton creationProblemId="creation-problem" />
    </AppProvider>
  );
  const newNotebook = screen.getByRole('button', {name: 'New notebook', exact: true});
  await newNotebook.click();
  await expect.element(screen.getByRole('alert').filter({hasText: STORAGE_FULL})).toBeVisible();
  await expect.element(newNotebook).toHaveAccessibleDescription(STORAGE_FULL);
});

/*
 * Helpers.
 */

/** What React Aria's shared live region holds now, one entry per announcement. */
function readAnnouncements(): string[] {
  const region = document.querySelector('[data-live-announcer]');
  return [...(region?.querySelectorAll('[role="log"][aria-live="polite"] > div') ?? [])].map(
    entry => entry.textContent ?? ''
  );
}
