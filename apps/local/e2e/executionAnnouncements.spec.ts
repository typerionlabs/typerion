import type {Page} from '@playwright/test';

import {gotoHydrated, waitForRuntimeIdle} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Tests.
 */

test('a new notebook announces the console result of Run all without moving focus', async ({page}) => {
  await gotoHydrated(page, '/');
  await page.getByRole('main').getByRole('button', {name: 'New notebook', exact: true}).click();
  const source = page.getByRole('textbox', {name: 'Source of cell cell-1', exact: true});
  await source.fill('console.log(9 * 9);');
  await expect(source).toHaveText('console.log(9 * 9);');
  const run = page.getByRole('button', {name: 'Run all', exact: true});
  const hasDirectRun = await run.isVisible();
  const trigger = hasDirectRun ? run : page.getByRole('button', {name: 'More actions', exact: true});
  await trigger.click();
  if (!hasDirectRun) {
    await page.getByRole('menuitem', {name: 'Run all', exact: true}).click();
  }
  await expect(page.getByRole('list', {name: 'Console output'})).toHaveText('81');
  await expectPoliteResult(page, '1 cell ran, none failed. Cell cell-1 finished: 81');
  await expect(trigger).toBeFocused();
});

test('amount announces its changed readout after each committed edit', async ({page}) => {
  await gotoHydrated(page, '/examples/typescript-imports');
  const amount = page.getByRole('textbox', {name: 'amount, typed', exact: true});
  await expect(amount).toHaveValue('40');
  await waitForRuntimeIdle(page);
  for (const value of ['55', '56']) {
    await amount.fill(value);
    await amount.press('Enter');
    await expectPoliteResult(page, `Cell gauge updated: ${value}% in blue`);
    await expect(amount).toBeFocused();
  }
});

/*
 * Helpers.
 */

/** @sideEffect Reads Chromium's native tree after the result enters its polite live region. */
async function expectPoliteResult(page: Page, text: string): Promise<void> {
  await expect(page.locator('[role="log"][aria-live="polite"]')).toContainText(text);
  const session = await page.context().newCDPSession(page);
  try {
    const tree = await session.send('Accessibility.getFullAXTree');
    const messages = tree.nodes.filter(
      node => node.role?.value === 'StaticText' && node.name?.value === text
    );
    expect(messages).toHaveLength(1);
    const entry = tree.nodes.find(node => node.nodeId === messages[0]?.parentId);
    const log = tree.nodes.find(node => node.nodeId === entry?.parentId);
    expect(log?.role?.value).toBe('log');
    expect(log?.properties).toContainEqual({name: 'live', value: {type: 'token', value: 'polite'}});
  } finally {
    await session.detach();
  }
}
