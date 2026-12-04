import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {readTouchReach, tapFinger} from '@typerionlabs/ui/testing/pointer';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {createHistoryDraft} from '#/history.fixture.ts';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;
const WAIT_MS = 30_000;
const NEWEST_VERSION_INDEX = 0;
const REPLACED_VERSION_INDEX = 1;

/*
 * Tests.
 */

test('the phone sheet previews by touch without stuck hover and returns safely to the draft', async () => {
  await page.viewport(1440, 900);
  const fixture = await createHistoryDraft(3);
  const saved = (await fixture.store.readSaved(fixture.id))!;
  const draft = saved.savedText;
  onTestFinished(async () => {
    await fixture.store.remove(fixture.id);
  });
  await fixture.store.versions!.capture(
    fixture.id,
    `${draft}\n<!-- cell notes -->\n\nEarlier notes.\n`,
    saved.version,
    {reason: 'other-writer'}
  );
  const client = new QueryClient();
  onTestFinished(() => client.clear());
  const screen = await render(
    <AppProvider host={fixture.host} queryClient={client}>
      <AppShell currentId={fixture.id}>
        <DraftPage id={fixture.id} />
      </AppShell>
    </AppProvider>
  );
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  await expect.element(trigger, {timeout: WAIT_MS}).toBeEnabled();
  const target = trigger.element().getBoundingClientRect();
  expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await tapFinger(trigger.element());
  await expect.element(trigger).toHaveAttribute('aria-pressed', 'true');
  expect(trigger.element().hasAttribute('data-hovered')).toBe(false);
  await screen.getByRole('button', {name: 'Close panel'}).click();
  await expect.element(trigger).toHaveAttribute('aria-pressed', 'false');
  await page.viewport(390, 844);
  await expect
    .element(screen.getByRole('button', {name: 'More actions', exact: true}), {timeout: WAIT_MS})
    .toBeEnabled();
  await screen.getByRole('button', {name: 'More actions', exact: true}).click();
  await screen.getByRole('menuitem', {name: 'History', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'History', exact: true});
  await expect.element(dialog).toBeVisible();
  await vi.waitFor(() => {
    expect(dialog.element().getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    expect(dialog.element().closest('[data-entering]')).toBeNull();
  });
  const geometry = readPhoneGeometry();
  const sheet = dialog.element();
  expect(geometry.footer.y + geometry.footer.height).toBeCloseTo(
    sheet.getBoundingClientRect().bottom - Number.parseFloat(getComputedStyle(sheet).paddingBottom),
    0
  );
  const row = dialog.getByRole('button', {name: /^Version,/}).first();
  const box = row.element().getBoundingClientRect();
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await tapFinger(row.element());
  await expect
    .element(dialog.getByRole('region', {name: 'Version preview'}), {timeout: WAIT_MS})
    .toBeVisible();
  await expect.element(dialog.getByRole('button', {name: 'Restore this version'})).toBeEnabled();
  await expect.element(dialog.getByText('Earlier notes.')).toBeVisible();
  const back = dialog.getByRole('button', {name: 'Back to history'});
  await expect.element(back).toHaveFocus();
  expect(back.element().matches(':focus-visible')).toBe(false);
  expect(getComputedStyle(back.element()).outlineStyle).toBe('none');
  expect(readPhoneGeometry()).toEqual(geometry);
  expect((await fixture.store.readSaved(fixture.id))!.savedText).toBe(draft);
  for (const button of dialog.getByRole('button').elements()) {
    const target = readTouchReach(button);
    const face = button.getBoundingClientRect();
    const width = Math.max(face.width, Number.isFinite(target.width) ? target.width : 0);
    const height = Math.max(face.height, Number.isFinite(target.height) ? target.height : 0);
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(button.hasAttribute('data-hovered')).toBe(false);
  }
  await tapFinger(dialog.getByRole('button', {name: 'Back to history'}).element());
  expect(readPhoneGeometry()).toEqual(geometry);
  await expect.element(row).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect.element(dialog.getByRole('region', {name: 'Version preview'})).toBeVisible();
  await expect.element(back).toHaveFocus();
  expect(back.element().matches(':focus-visible')).toBe(true);
  expect(getComputedStyle(back.element()).outlineStyle).toBe('solid');
  const backFace = back.element().getBoundingClientRect();
  const backStyle = getComputedStyle(back.element());
  const ringOutset = Math.max(
    0,
    Number.parseFloat(backStyle.outlineWidth) + Number.parseFloat(backStyle.outlineOffset)
  );
  const sheetFace = sheet.getBoundingClientRect();
  expect(backFace.left - ringOutset).toBeGreaterThanOrEqual(sheetFace.left);
  expect(backFace.top - ringOutset).toBeGreaterThanOrEqual(sheetFace.top);
  expect(backFace.right + ringOutset).toBeLessThanOrEqual(sheetFace.right);
  expect(backFace.bottom + ringOutset).toBeLessThanOrEqual(sheetFace.bottom);
  await userEvent.keyboard('{Escape}');
  await expect.element(row).toHaveFocus();
  await expect.element(dialog).toBeVisible();
  for (const versionIndex of [NEWEST_VERSION_INDEX, REPLACED_VERSION_INDEX]) {
    await tapFinger(dialog.getByRole('button', {name: /^Version,/}).elements()[versionIndex]!);
    await expect.element(dialog.getByRole('button', {name: 'Restore this version'})).toBeEnabled();
    await tapFinger(dialog.getByRole('button', {name: 'Restore this version'}).element());
    await expect.element(dialog.getByRole('button', {name: 'Current draft'})).toBeVisible();
    expect(readPhoneGeometry()).toEqual(geometry);
    expect(
      dialog
        .getByRole('button', {name: /^Version,/})
        .first()
        .element()
        .getBoundingClientRect().height
    ).toBe(box.height);
  }
  await dialog.getByRole('button', {name: 'Close panel'}).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect((await fixture.store.readSaved(fixture.id))!.savedText).toBe(draft);
});

/*
 * Helpers.
 */

/** @sideEffect Reads the sheet's fixed boxes. */
function readPhoneGeometry() {
  const readBox = (selector: string) => {
    const {x, y, width, height} = document.querySelector(selector)!.getBoundingClientRect();
    return {x, y, width, height};
  };
  return {
    heading: readBox('[data-panel-header]'),
    region: readBox('[data-history-region]'),
    footer: readBox('[data-history] footer')
  };
}
