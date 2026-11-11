import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {LinkProvider} from '@typerionlabs/ui';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import type {OpenDraftAccess} from '#/types/draftActions.ts';
import type {EditorHost} from '#/types/host.ts';
import {useOpenDraftAccess} from '#/useOpenDraftAccess.ts';

/*
 * Constants.
 */

const SANDBOX = 'http://sandbox.localhost:1';

/** An editor's access exists for a host that acts on its drafts, as one with menu actions does. */
const ACTING_SLOTS = {notebookMenuActions: () => []};

/*
 * Tests.
 */

test('the reader answers the open editor’s access, and nothing for another store or once it closes', async () => {
  const host = {...createMemoryHost({sandboxOrigin: SANDBOX}), slots: ACTING_SLOTS};
  const other = createMemoryHost({sandboxOrigin: SANDBOX});
  const held: {read?: OpenDraftAccess} = {};
  const screen = await render(
    <Page host={host} providerKey="one" isOpen onKeep={read => keep(held, read)} />
  );
  await screen.getByRole('button', {name: 'Keep reader'}).click();

  await vi.waitFor(() => expect(held.read?.(host.store, SAMPLE_ID)?.notebookId).toBe(SAMPLE_ID));
  expect(held.read?.(other.store, SAMPLE_ID)).toBeUndefined();

  await screen.rerender(
    <Page host={host} providerKey="one" isOpen={false} onKeep={read => keep(held, read)} />
  );
  await vi.waitFor(() => expect(held.read?.(host.store, SAMPLE_ID)).toBeUndefined());
});

test('a reader kept past its provider answers nothing, and the new provider’s answers its own editor', async () => {
  const host = {...createMemoryHost({sandboxOrigin: SANDBOX}), slots: ACTING_SLOTS};
  const before: {read?: OpenDraftAccess} = {};
  const after: {read?: OpenDraftAccess} = {};
  const screen = await render(
    <Page host={host} providerKey="one" isOpen onKeep={read => keep(before, read)} />
  );
  await screen.getByRole('button', {name: 'Keep reader'}).click();
  await vi.waitFor(() => expect(before.read?.(host.store, SAMPLE_ID)).toBeDefined());
  const stale = before.read?.(host.store, SAMPLE_ID);

  // A change of owner rekeys the provider, which closes every editor it had open.
  await screen.rerender(<Page host={host} providerKey="two" isOpen onKeep={read => keep(after, read)} />);
  await screen.getByRole('button', {name: 'Keep reader'}).click();

  await vi.waitFor(() => expect(after.read?.(host.store, SAMPLE_ID)?.notebookId).toBe(SAMPLE_ID));
  expect(before.read?.(host.store, SAMPLE_ID)).toBeUndefined();
  expect(after.read?.(host.store, SAMPLE_ID)).not.toBe(stale);
});

/*
 * Helpers.
 */

/** An app page with the sample notebook's editor open or not, and a button that keeps its reader. */
function Page({
  host,
  providerKey,
  isOpen,
  onKeep
}: {
  host: EditorHost;
  providerKey: string;
  isOpen: boolean;
  onKeep: (read: OpenDraftAccess) => void;
}) {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <LinkProvider navigate={host.navigate}>
      <AppProvider key={providerKey} host={host} queryClient={queryClient}>
        <AppShell currentId={SAMPLE_ID}>
          <KeepReader onKeep={onKeep} />
          {isOpen && <DraftPage id={SAMPLE_ID} />}
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
}

function KeepReader({onKeep}: {onKeep: (read: OpenDraftAccess) => void}) {
  const read = useOpenDraftAccess();
  return (
    <button type="button" onClick={() => onKeep(read)}>
      Keep reader
    </button>
  );
}

/** @sideEffect Mutates `holder`. */
function keep(holder: {read?: OpenDraftAccess}, read: OpenDraftAccess): void {
  holder.read = read;
}
