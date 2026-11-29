import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {StrictMode} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {readVersionValue} from '#/browserStore.fixture.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {createHistoryDraft} from '#/history.fixture.ts';
import {forgetFreshNotebook, markFreshNotebook} from '#/lib/freshNotebooks.ts';
import type {NotebookVersion, NotebookVersionAnswer} from '#/types/host.ts';
import {resizeViewport} from '#/viewport.fixture.ts';

/*
 * Constants.
 */

const WAIT_MS = 30_000;

/*
 * Tests.
 */

test('preloads metadata with the notebook and omits History when the store has no versions', async () => {
  await resizeViewport(1700);
  const fixture = await createHistoryDraft(0);
  onTestFinished(async () => {
    await fixture.store.remove(fixture.id);
  });
  const pending = createDeferred<NotebookVersionAnswer<readonly NotebookVersion[]>>();
  const list = vi.spyOn(fixture.store.versions!, 'list').mockReturnValue(pending.promise);
  const opened = vi.spyOn(fixture.store, 'open');
  const client = new QueryClient();
  onTestFinished(() => client.clear());
  const screen = await render(
    <AppProvider host={fixture.host} queryClient={client}>
      <DraftPage id={fixture.id} />
    </AppProvider>
  );
  await vi.waitFor(() => {
    expect(opened).toHaveBeenCalled();
    expect(list).toHaveBeenCalled();
  });
  expect(document.querySelector('[data-history-version]')).toBeNull();
  pending.resolve({kind: 'ok', value: []});
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  await expect.element(trigger, {timeout: WAIT_MS}).toBeEnabled();
  await trigger.click();
  await expect.element(screen.getByText('No versions yet.')).toBeVisible();
  await screen.unmount();
  const store = {...fixture.store, versions: undefined};
  const without = await render(
    <AppProvider host={{...fixture.host, store}} queryClient={new QueryClient()}>
      <DraftPage id={fixture.id} />
    </AppProvider>
  );
  await expect.element(without.getByRole('textbox', {name: 'Title'}), {timeout: WAIT_MS}).toBeVisible();
  await expect.element(without.getByRole('button', {name: 'History', exact: true})).not.toBeInTheDocument();
  list.mockRestore();
});

test('a freshly created notebook keeps its real editor while only History waits for metadata', async () => {
  await resizeViewport(1700);
  const fixture = await createHistoryDraft(0);
  markFreshNotebook(fixture.store, (await fixture.store.open(fixture.id))!, undefined);
  onTestFinished(async () => {
    forgetFreshNotebook(fixture.store, fixture.id);
    await fixture.store.remove(fixture.id);
  });
  const pending = createDeferred<NotebookVersionAnswer<readonly NotebookVersion[]>>();
  const list = vi.spyOn(fixture.store.versions!, 'list').mockReturnValue(pending.promise);
  onTestFinished(() => list.mockRestore());
  const client = new QueryClient();
  onTestFinished(() => client.clear());
  const screen = await render(
    <AppProvider host={fixture.host} queryClient={client}>
      <DraftPage id={fixture.id} />
    </AppProvider>
  );
  await expect.element(screen.getByRole('textbox', {name: 'Source of cell sample'})).toBeVisible();
  expect(document.querySelector('[data-pending-cells]')).toBeNull();
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  await expect.element(trigger).toBeDisabled();
  pending.resolve({kind: 'ok', value: []});
  await expect.element(trigger).toBeEnabled();
  await trigger.click();
  await expect.element(screen.getByText('No versions yet.')).toBeVisible();
});

test('keyboard previews inert source, returns to the row, reverts and recovers the previous draft', async () => {
  const {screen, fixture} = await openHistory(3);
  const original = (await fixture.store.readSaved(fixture.id))!.savedText;
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  const rows = screen.getByRole('button', {name: /^Version,/});
  rows.first().element().focus();
  await userEvent.keyboard('{Enter}');
  const preview = screen.getByRole('region', {name: 'Version preview'});
  await expect
    .element(preview.getByRole('heading', {name: 'Sampling, step 3'}), {timeout: WAIT_MS})
    .toBeVisible();
  expect(preview.element().querySelector('iframe, textarea, [contenteditable="true"]')).toBeNull();
  expect((await fixture.store.readSaved(fixture.id))!.savedText).toBe(original);
  await screen.getByRole('button', {name: 'Back to history'}).click();
  await expect.element(rows.first()).toHaveFocus();
  await userEvent.keyboard(' ');
  await expect.element(screen.getByRole('button', {name: 'Revert version'})).toBeEnabled();
  await screen.getByRole('button', {name: 'Revert version'}).click();
  await expect
    .element(screen.getByRole('button', {name: /Version,.*restored/i}), {timeout: WAIT_MS})
    .toBeVisible();
  await expect.element(rows.first()).toHaveFocus();
  expect((await fixture.store.readSaved(fixture.id))!.savedText).toContain('Sampling, step 3');
  const history = await readVersionValue(fixture.store.versions!.list(fixture.id));
  expect(await readVersionValue(fixture.store.versions!.read(fixture.id, history.at(-2)!.id))).toBe(original);
  await rows.nth(1).click();
  await expect.element(preview.getByRole('heading', {name: 'Sampling, explained'})).toBeVisible();
  await screen.getByRole('button', {name: 'Revert version'}).click();
  await vi.waitFor(async () => expect((await fixture.store.readSaved(fixture.id))!.savedText).toBe(original));
  await expect.element(screen.getByRole('button', {name: 'Return to draft'})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
});

for (const count of [0, 3, 25]) {
  test(`${count} versions keep the region, rows and footer fixed through arrivals, loading, preview and revert`, async () => {
    const {screen, fixture} = await openHistory(count);
    expect(screen.getByRole('button', {name: /^Version,/}).elements()).toHaveLength(count);
    const geometry = readGeometry();
    const saved = (await fixture.store.readSaved(fixture.id))!;
    await fixture.store.versions!.capture(fixture.id, `${saved.savedText}\n`, saved.version, {
      reason: 'other-writer'
    });
    expect(readGeometry()).toEqual(geometry);
    if (count === 0) {
      await expect.element(screen.getByText('No versions yet.')).toBeVisible();
      return;
    }
    const pending = createDeferred<void>();
    const read = fixture.store.versions!.read;
    const spy = vi.spyOn(fixture.store.versions!, 'read').mockImplementation(async (...args) => {
      await pending.promise;
      return read(...args);
    });
    const rowHeights = Array.from(
      document.querySelectorAll('[data-history-version]'),
      row => row.getBoundingClientRect().height
    );
    await screen
      .getByRole('button', {name: /^Version,/})
      .first()
      .click();
    expect(readGeometry()).toEqual(geometry);
    pending.resolve();
    await expect
      .element(screen.getByRole('button', {name: 'Revert version'}), {timeout: WAIT_MS})
      .toBeEnabled();
    expect(readGeometry()).toEqual(geometry);
    await screen.getByRole('button', {name: 'Back to history'}).click();
    expect(readGeometry()).toEqual(geometry);
    expect(
      Array.from(
        document.querySelectorAll('[data-history-version]'),
        row => row.getBoundingClientRect().height
      )
    ).toEqual(rowHeights);
    spy.mockRestore();
    await screen
      .getByRole('button', {name: /^Version,/})
      .first()
      .click();
    await expect.element(screen.getByRole('button', {name: 'Revert version'})).toBeEnabled();
    await screen.getByRole('button', {name: 'Revert version'}).click();
    await expect
      .element(screen.getByRole('button', {name: /Version,.*restored/i}), {timeout: WAIT_MS})
      .toBeVisible();
    expect(readGeometry()).toEqual(geometry);
    expect(
      Array.from(
        document.querySelectorAll('[data-history-version]'),
        row => row.getBoundingClientRect().height
      ).every(height => height === rowHeights[0])
    ).toBe(true);
  });
}

test('unavailable source and a refused revert keep the draft safe and the panel fixed', async () => {
  const {screen, fixture} = await openHistory(3);
  const original = (await fixture.store.readSaved(fixture.id))!.savedText;
  const geometry = readGeometry();
  const read = vi
    .spyOn(fixture.store.versions!, 'read')
    .mockResolvedValueOnce({kind: 'ok', value: undefined});
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  await screen
    .getByRole('button', {name: /^Version,/})
    .first()
    .click();
  const preview = screen.getByRole('region', {name: 'Version preview'});
  await expect.element(preview.getByRole('alert')).toBeVisible();
  expect(readGeometry()).toEqual(geometry);
  expect((await fixture.store.readSaved(fixture.id))!.savedText).toBe(original);
  await screen.getByRole('button', {name: 'Back to history'}).click();
  read.mockRestore();
  vi.spyOn(fixture.store.versions!, 'revert').mockResolvedValueOnce({
    kind: 'refused',
    message: 'Storage is full.'
  });
  await screen
    .getByRole('button', {name: /^Version,/})
    .first()
    .click();
  await expect.element(preview.getByRole('heading', {name: 'Sampling, step 3'})).toBeVisible();
  await screen.getByRole('button', {name: 'Revert version'}).click();
  await expect.element(screen.getByRole('alert')).toBeVisible();
  expect(readGeometry()).toEqual(geometry);
  expect((await fixture.store.readSaved(fixture.id))!.savedText).toBe(original);
});

/*
 * Helpers.
 */

async function openHistory(count: number) {
  await resizeViewport(1700);
  const fixture = await createHistoryDraft(count);
  onTestFinished(async () => {
    await fixture.store.remove(fixture.id);
  });
  const client = new QueryClient();
  onTestFinished(() => client.clear());
  const screen = await render(
    <StrictMode>
      <AppProvider host={fixture.host} queryClient={client}>
        <AppShell currentId={fixture.id}>
          <DraftPage id={fixture.id} />
        </AppShell>
      </AppProvider>
    </StrictMode>
  );
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  await expect.element(trigger, {timeout: WAIT_MS}).toBeEnabled();
  await trigger.click();
  await expect.element(page.getByRole('heading', {name: 'History', exact: true})).toHaveFocus();
  return {screen, fixture};
}

function readGeometry() {
  return ['[data-page-bar]', '[data-history-region]', '[data-history-footer]'].map(selector => {
    const box = document.querySelector(selector)!.getBoundingClientRect();
    return {x: box.x, y: box.y, width: box.width, height: box.height};
  });
}
