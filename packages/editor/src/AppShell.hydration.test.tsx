import '#/index.css';
import {expect, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {renderEarlyShell} from '#/shellHydration.fixture.tsx';

/*
 * Tests.
 */

test('a drawer opened before hydration returns focus to its visible page trigger after native handoff', async () => {
  const shell = await renderEarlyShell();
  await page.getByRole('button', {name: 'Open sidebar'}).click();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBe('early');
  await expect
    .element(
      page.getByRole('navigation', {name: 'Your notebooks'}).getByRole('button', {name: 'Close sidebar'})
    )
    .toHaveFocus();
  await shell.hydrate();
  const drawer = page.getByRole('dialog', {name: 'Your notebooks'});
  await expect.element(drawer).toBeVisible();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  await userEvent.keyboard('{Escape}');
  await expect.element(drawer).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', {name: 'Open sidebar'})).toHaveFocus();
});
