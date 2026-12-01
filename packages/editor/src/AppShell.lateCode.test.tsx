import '#/index.css';
import {countLateCodeReports, withGoneExport} from '@typerionlabs/ui/testing/missing-chunk';
import {expect, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {renderEarlyShell} from '#/shellHydration.fixture.tsx';
import type * as SidebarDrawerModule from '#/SidebarDrawer.tsx';

/*
 * Constants.
 */

const chunk = vi.hoisted(() => ({isGone: true, loads: 0}));

vi.mock('#/SidebarDrawer.tsx', async importOriginal =>
  withGoneExport(chunk, await importOriginal<typeof SidebarDrawerModule>(), 'SidebarDrawer')
);

/*
 * Tests.
 */

test('a phone drawer whose code is gone leaves the page, says so, and opens once its code is back', async () => {
  const reports = countLateCodeReports();
  const shell = await renderEarlyShell();
  await shell.hydrate();
  await expect.poll(() => reports.count).toBe(1);
  const note = page.getByRole('textbox', {name: 'Notebook note'});
  await userEvent.type(note, 'Still usable');
  await expect.element(note).toHaveValue('Still usable');
  await expect.element(page.getByRole('heading', {name: 'sample'})).toBeVisible();

  chunk.isGone = false;
  await page.getByRole('button', {name: 'Show sidebar'}).click();

  await expect.element(page.getByRole('dialog', {name: 'Your notebooks'})).toBeVisible();
  expect(chunk.loads).toBe(2);
});
