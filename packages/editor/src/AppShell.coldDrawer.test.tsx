import '#/index.css';
import {expect, onTestFinished, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {renderEarlyShell} from '#/shellHydration.fixture.tsx';
import type * as SidebarDrawerModule from '#/SidebarDrawer.tsx';

const delivery = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  const {promise, resolve} = createDeferred<void>();
  return {promise, release: () => resolve(undefined), hasStarted: false, hasDelivered: false};
});

vi.mock('#/SidebarDrawer.tsx', async importOriginal => {
  delivery.hasStarted = true;
  const actual = await importOriginal<typeof SidebarDrawerModule>();
  await delivery.promise;
  delivery.hasDelivered = true;
  return actual;
});

test('changing notebooks during the actual drawer import retires early markup and releases the page', async () => {
  onTestFinished(() => delivery.release());
  const shell = await renderEarlyShell();
  await page.getByRole('button', {name: 'Open sidebar'}).click();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBe('early');
  await shell.hydrate();
  await vi.waitFor(() => expect(delivery.hasStarted).toBe(true));
  await page
    .getByRole('navigation', {name: 'Your notebooks'})
    .getByRole('link', {name: 'other', exact: true})
    .click();
  await expect.poll(() => shell.container.querySelector('h1')?.textContent).toBe('other');
  delivery.release();
  await vi.waitFor(() => expect(delivery.hasDelivered).toBe(true));
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  const note = page.getByRole('textbox', {name: 'Notebook note'});
  await userEvent.type(note, 'Still usable');
  await expect.element(note).toHaveValue('Still usable');
});
