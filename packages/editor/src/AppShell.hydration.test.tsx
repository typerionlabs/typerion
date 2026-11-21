import '#/index.css';
import {moveMouse} from '@typerionlabs/ui/testing/pointer';
import {act} from 'react';
import {expect, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {createMemoryHost} from '#/host.fixture.ts';
import {renderEarlyShell} from '#/shellHydration.fixture.tsx';
import type {NotebookSummary} from '#/types/host.ts';

/*
 * Constants.
 */

const VIEWPORT_INSET_PX = 1;
const PAGE_TRIGGER_SELECTOR = 'header[data-page-bar] [data-sidebar-toggle]';

/*
 * Tests.
 */

test('an empty kept list stays quiet until loading confirms it is empty', async () => {
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const pending = createDeferred<readonly NotebookSummary[]>();
  const shell = await renderEarlyShell({
    viewport: {width: 1280, height: 900},
    storedChoice: 'open',
    host: {
      ...base,
      notebookGroups: [
        {
          key: 'pending',
          label: 'Pending',
          ownerKey: undefined,
          edit: base.paths.edit,
          store: {...base.store, readKeptList: () => [], list: () => pending.promise}
        }
      ]
    }
  });
  expect(shell.container.textContent).not.toContain('Your notebooks show up here.');
  await shell.hydrate();
  await expect.element(page.getByText('Your notebooks show up here.')).not.toBeInTheDocument();
  await act(async () => {
    pending.resolve([]);
  });
  await expect.element(page.getByText('Your notebooks show up here.')).toBeVisible();
});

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
