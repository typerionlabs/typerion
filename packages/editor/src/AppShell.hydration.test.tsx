import '#/index.css';
import {moveMouse} from '@typerionlabs/ui/testing/pointer';
import {expect, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {renderEarlyShell} from '#/shellHydration.fixture.tsx';

/*
 * Constants.
 */

const VIEWPORT_INSET_PX = 1;
const PAGE_TRIGGER_SELECTOR = 'header[data-page-bar] [data-sidebar-toggle]';

/*
 * Tests.
 */

test('a drawer opened before hydration returns focus to its visible page trigger after native handoff', async () => {
  const shell = await renderEarlyShell();
  const trigger = readPageTrigger(shell.container);
  const away = {x: window.innerWidth - VIEWPORT_INSET_PX, y: window.innerHeight - VIEWPORT_INSET_PX};
  await moveMouse(away);
  const restingFeedback = getComputedStyle(trigger).backgroundImage;
  await page.getByRole('button', {name: 'Open sidebar'}).click();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBe('early');
  await expect
    .element(
      page.getByRole('navigation', {name: 'Your notebooks'}).getByRole('button', {name: 'Close sidebar'})
    )
    .toHaveFocus();
  await moveMouse(away);
  expect(trigger.hasAttribute('aria-expanded')).toBe(false);
  expect(getComputedStyle(trigger).backgroundImage).toBe(restingFeedback);
  await shell.hydrate();
  const drawer = page.getByRole('dialog', {name: 'Your notebooks'});
  await expect.element(drawer).toBeVisible();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  const hydratedTrigger = readPageTrigger(shell.container);
  expect(hydratedTrigger.hasAttribute('aria-expanded')).toBe(false);
  expect(getComputedStyle(hydratedTrigger).backgroundImage).toBe(restingFeedback);
  await userEvent.keyboard('{Escape}');
  await expect.element(drawer).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', {name: 'Open sidebar'})).toHaveFocus();
});

/*
 * Helpers.
 */

/** The page's trigger remains mounted but inert behind the open drawer. */
function readPageTrigger(container: Element): HTMLButtonElement {
  const trigger = container.querySelector<HTMLButtonElement>(PAGE_TRIGGER_SELECTOR);
  if (trigger === null) {
    throw new Error('The page drawer trigger must stay mounted.');
  }
  return trigger;
}
