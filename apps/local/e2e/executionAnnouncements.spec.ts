import type {Page} from '@playwright/test';

import {gotoHydrated, waitForRuntimeIdle} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Tests.
 */

test('a fresh notebook speaks each pressed outcome once through an already mounted polite region', async ({
  page
}) => {
  await gotoHydrated(page, '/');
  await page.getByRole('main').getByRole('button', {name: 'New notebook', exact: true}).click();
  await observePoliteResults(page);
  const source = page.getByRole('textbox', {name: 'Source of cell cell-1', exact: true});
  const run = page.getByRole('button', {name: 'Run cell cell-1', exact: true});
  const outcomes = [
    {source: 'console.log(8 * 7);', message: 'Cell cell-1 finished: 56'},
    {source: 'void 0;', message: 'Cell cell-1 ran.'},
    {source: "throw new Error('No result.');", message: 'Cell cell-1 failed: Error: No result.'}
  ];
  for (const outcome of outcomes) {
    await source.fill(outcome.source);
    await waitForRuntimeIdle(page);
    await expect.poll(() => readPoliteResults(page)).toEqual([]);
    await run.click();
    await expectPoliteResult(page, outcome.message);
    await expect.poll(() => readPoliteResults(page)).toEqual([outcome.message]);
    await expect(run).toBeFocused();
    await page.evaluate(() => {
      const state = window as unknown as {politeResults: string[]};
      state.politeResults = [];
    });
  }
});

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
  await expect(page.getByLabel('Readout of cell gauge', {exact: true})).toHaveText('40% in blue');
  await observePoliteResults(page);
  for (const value of ['55', '56']) {
    await amount.fill(value);
    await amount.press('Enter');
    await expectPoliteResult(page, `Cell gauge updated: ${value}% in blue`);
    await expect(amount).toBeFocused();
    await expect.poll(() => readPoliteResults(page)).toEqual([`Cell gauge updated: ${value}% in blue`]);
    await page.evaluate(() => {
      const state = window as unknown as {politeResults: string[]};
      state.politeResults = [];
    });
  }
});

for (const retry of ['recovers', 'is rejected again'] as const) {
  test(`a rejected run keeps its output and retry ${retry} in a new sandbox without reloading`, async ({
    page
  }) => {
    const reasons = new Set<string>();
    page.on('console', message => {
      if (message.type() === 'error') {
        reasons.add(message.text());
      }
    });
    await page.addInitScript(() => {
      window.addEventListener('message', event => {
        if (
          (Reflect.get(window, 'shouldRejectNextRun') === true ||
            sessionStorage.getItem('rejectRetry') === 'yes') &&
          event.data?.channel === 'typerion-runtime' &&
          event.data.type === 'run'
        ) {
          event.data.unexpected = 'deliberately invalid run';
          Reflect.set(window, 'shouldRejectNextRun', false);
          sessionStorage.removeItem('rejectRetry');
        }
      });
    });
    await gotoHydrated(page, '/');
    await page.getByRole('main').getByRole('button', {name: 'New notebook', exact: true}).click();
    const source = page.getByRole('textbox', {name: 'Source of cell cell-1', exact: true});
    const run = page.getByRole('button', {name: 'Run cell cell-1', exact: true});
    await source.fill('console.log(6 * 7);');
    await run.click();
    const output = page.getByRole('list', {name: 'Console output'});
    await expect(output).toHaveText('42');
    await page
      .frameLocator('iframe[title="Notebook runtime"]')
      .locator('html')
      .evaluate(() => {
        Reflect.set(window, 'shouldRejectNextRun', true);
      });
    await source.fill('console.log(7 * 7);');
    await run.click();
    const notice = page.getByRole('status').filter({
      hasText: "This run couldn't start. Try again. If it still won't start, reload the page."
    });
    await expect(notice).toBeVisible();
    await expect(output).toHaveText('42');
    await expect(page.getByText('Output · Previous result', {exact: true}).first()).toBeVisible();
    await expect(page.getByText(/^(Running…|Updating…)$/)).toHaveCount(0);
    await expect.poll(() => [...reasons].some(reason => reason.includes('unexpected'))).toBe(true);
    await page.evaluate(() => {
      document.documentElement.dataset.recoveryProof = 'kept';
    });
    const rejectedFrame = await page.locator('iframe[title="Notebook runtime"]').elementHandle();
    if (retry === 'is rejected again') {
      await page
        .frameLocator('iframe[title="Notebook runtime"]')
        .locator('html')
        .evaluate(() => sessionStorage.setItem('rejectRetry', 'yes'));
    }
    const replacement = Promise.withResolvers<void>();
    await page.route(
      url => url.pathname.endsWith('/runtime.html'),
      async route => {
        await replacement.promise;
        await route.continue();
      }
    );
    await page.getByRole('button', {name: 'Try again', exact: true}).click();
    await expect(notice).toHaveCount(0);
    replacement.resolve();
    if (retry === 'is rejected again') {
      await expect(notice).toBeVisible();
      await expect(output).toHaveText('42');
      await page.getByRole('button', {name: 'Try again', exact: true}).click();
    }
    await expect(output).toHaveText('49');
    await expect(notice).toHaveCount(0);
    expect(await rejectedFrame?.evaluate(element => element.isConnected)).toBe(false);
    await expect(page.locator('html')).toHaveAttribute('data-recovery-proof', 'kept');
  });
}

/*
 * Helpers.
 */

/** @sideEffect Reads the accessible tree, plus Chromium's native live properties when available. */
async function expectPoliteResult(page: Page, text: string): Promise<void> {
  await expect(page.locator('[role="log"][aria-live="polite"]')).toContainText(text);
  expect(await page.locator('[role="log"][aria-live="polite"]').ariaSnapshot()).toContain(text);
  if (page.context().browser()?.browserType().name() !== 'chromium') {
    return;
  }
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

/** @sideEffect Records run outcomes and readouts added to a previously observed polite region. */
async function observePoliteResults(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as {politeResults: string[]};
    state.politeResults = [];
    const selector = '[role="log"][aria-live="polite"]';
    const mounted = new WeakSet(document.querySelectorAll(selector));
    new MutationObserver(records => {
      for (const record of records) {
        if (!(record.target instanceof Element) || !mounted.has(record.target)) {
          continue;
        }
        const messages = [...record.addedNodes]
          .map(node => node.textContent ?? '')
          .filter(text => /^Cell \S+ (?:finished[:.]|failed[:.]|ran\.|updated:)/.test(text));
        state.politeResults = [...state.politeResults, ...messages];
      }
      for (const region of document.querySelectorAll(selector)) {
        mounted.add(region);
      }
    }).observe(document.body, {childList: true, subtree: true});
  });
}

function readPoliteResults(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => {
    const state = window as unknown as {politeResults: readonly string[]};
    return state.politeResults;
  });
}
