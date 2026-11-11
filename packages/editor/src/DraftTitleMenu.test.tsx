import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {DraftTitleMenu} from '#/DraftTitleMenu.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';

/*
 * Tests.
 */

test('an untitled draft has a named title menu and returns focus after cancelling deletion', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <DraftTitleMenu id={SAMPLE_ID} title="" store={host.store} download={undefined} access={undefined} />
    </AppProvider>
  );
  const trigger = page.getByRole('button');
  await expect.element(trigger).toHaveAccessibleName('Untitled');
  await userEvent.click(trigger);
  await userEvent.click(page.getByRole('menuitem', {name: 'Delete…'}));
  await expect.element(page.getByRole('alertdialog', {name: 'Delete this notebook?'})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  expect(await host.store.open(SAMPLE_ID)).toBeDefined();
});
