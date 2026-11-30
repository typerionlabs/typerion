import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {createHistoryCapacityDraft, HISTORY_CAPACITY} from '#/historyCapacity.fixture.ts';
import {resizeViewport} from '#/viewport.fixture.ts';

/*
 * Constants.
 */

const ROW_HEIGHT = 64;
const SIZES = [
  {width: 1700, height: 900},
  {width: 320, height: 900},
  // The CSS viewport of a 1700 × 900 window at 200% browser zoom.
  {width: 850, height: 450}
];

/*
 * Tests.
 */

test.each(SIZES)(
  '75 rows scroll and return keyboard focus without moving chrome at $width × $height',
  async ({width, height}) => {
    await resizeViewport(width, height);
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
    await expect.element(screen.getByRole('textbox', {name: 'Title', exact: true})).toBeVisible();
    const trigger = screen.getByRole('button', {name: 'History', exact: true});
    if (trigger.elements().length > 0) {
      await expect.element(trigger).toBeEnabled();
      await trigger.click();
    } else {
      await screen.getByRole('button', {name: 'More actions', exact: true}).click();
      const item = screen.getByRole('menuitem', {name: 'History', exact: true});
      await expect.element(item).not.toHaveAttribute('aria-disabled', 'true');
      await item.click();
    }
    if (width === 320) {
      const dialog = screen.getByRole('dialog', {name: 'History', exact: true});
      await expect.element(dialog).toBeVisible();
      await vi.waitFor(() => expect(dialog.element().closest('[data-entering]')).toBeNull());
    }
    const panel =
      width === 320
        ? screen.getByRole('dialog', {name: 'History', exact: true})
        : screen.getByRole('region', {name: 'History', exact: true});
    const rows = panel.getByRole('button', {name: /^Version,/});
    await expect.element(rows.first()).toBeVisible();
    expect(rows.elements()).toHaveLength(HISTORY_CAPACITY);
    const geometry = readChrome(panel.element());
    for (const row of rows.elements()) {
      expect(row.getBoundingClientRect().height).toBe(ROW_HEIGHT);
    }
    const region = panel.element().querySelector<HTMLElement>('[data-history-region]')!;
    expect(region.scrollHeight).toBeGreaterThan(region.clientHeight);
    const oldest = rows.elements().at(-1)!;
    region.scrollTo({top: region.scrollHeight, behavior: 'instant'});
    oldest.focus({preventScroll: true});
    await expect.element(oldest).toHaveFocus();
    expect(region.scrollTop).toBeGreaterThan(0);
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect.element(rows.elements().at(-2)!).toHaveFocus();
    await userEvent.keyboard('{Tab}{Enter}');
    const preview = screen.getByRole('region', {name: 'Version preview'});
    await expect.element(preview.getByRole('heading', {name: 'Sampling, step 1'})).toBeVisible();
    expect(preview.element().querySelector('iframe, textarea, [contenteditable="true"]')).toBeNull();
    expect(readChrome(panel.element())).toEqual(geometry);
    await screen.getByRole('button', {name: 'Back to history'}).click();
    await expect.element(rows.elements().at(-1)!).toHaveFocus();
    expect(readChrome(panel.element())).toEqual(geometry);
    expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
  }
);

/*
 * Helpers.
 */

function readChrome(panel: Element) {
  return [
    document.querySelector('[data-page-bar]')!,
    ...['[data-panel-header]', '[data-history-region]', '[data-history-footer]'].map(selector =>
      panel.querySelector(selector)!
    )
  ].map(element => {
    const {x, y, width, height} = element.getBoundingClientRect();
    return {x, y, width, height};
  });
}
