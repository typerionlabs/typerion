import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {tapFinger} from '@typerionlabs/ui/testing/pointer';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {createHistoryCapacityDraft, HISTORY_CAPACITY} from '#/historyCapacity.fixture.ts';

/*
 * Constants.
 */

const MIN_TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test('the 75-row phone sheet reaches the oldest source without moving its header or footer', async () => {
  await page.viewport(320, 844);
  const fixture = await createHistoryCapacityDraft();
  onTestFinished(async () => {
    await fixture.store.remove(fixture.id);
  });
  const client = new QueryClient();
  onTestFinished(() => client.clear());
  const screen = await render(
    <AppProvider host={fixture.host} queryClient={client}>
      <AppShell currentId={fixture.id}>
        <DraftPage id={fixture.id} />
      </AppShell>
    </AppProvider>
  );
  await screen.getByRole('button', {name: 'More actions', exact: true}).click();
  const item = screen.getByRole('menuitem', {name: 'History', exact: true});
  await expect.element(item).not.toHaveAttribute('aria-disabled', 'true');
  await item.click();
  const dialog = screen.getByRole('dialog', {name: 'History', exact: true});
  await expect.element(dialog).toBeVisible();
  await vi.waitFor(() => {
    expect(dialog.element().getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    expect(dialog.element().closest('[data-entering]')).toBeNull();
  });
  const rows = dialog.getByRole('button', {name: /^Version,/});
  expect(rows.elements()).toHaveLength(HISTORY_CAPACITY);
  const fixed = [
    dialog.element().querySelector('[data-panel-header]')!,
    dialog.element().querySelector('[data-history-footer]')!
  ];
  const geometry = fixed.map(element => element.getBoundingClientRect().toJSON());
  const oldest = rows.elements().at(-1)!;
  const region = dialog.element().querySelector<HTMLElement>('[data-history-region]')!;
  region.scrollTo({top: region.scrollHeight, behavior: 'instant'});
  expect(oldest.getBoundingClientRect().height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(region.scrollTop).toBeGreaterThan(0);
  await vi.waitFor(() => {
    const box = oldest.getBoundingClientRect();
    expect(
      document
        .elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        ?.closest('[data-history-version]')
    ).toBe(oldest);
  });
  await tapFinger(oldest);
  await expect.element(dialog.getByRole('heading', {name: 'Sampling, step 1'})).toBeVisible();
  expect(fixed.map(element => element.getBoundingClientRect().toJSON())).toEqual(geometry);
  expect(
    dialog.getByRole('button', {name: 'Restore this version'}).element().hasAttribute('data-hovered')
  ).toBe(false);
  await tapFinger(dialog.getByRole('button', {name: 'Back to history'}).element());
  expect(fixed.map(element => element.getBoundingClientRect().toJSON())).toEqual(geometry);
  expect(rows.elements().at(-1)!.hasAttribute('data-hovered')).toBe(false);
  expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
});
