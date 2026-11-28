import {choosePreview, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const RUN_MS = 60_000;
const CPU_RATES = [1, 6] as const;
const FROZEN_NOTICE = "Its last run never finished, so it didn't run.";
const LOST_NOTICE = 'This cell ran out of memory or stopped answering, so the page restarted without it.';
const NOTEBOOK = `---
typerion: 1
title: Runaway
---

\`\`\`ts {#deep}
function down(n: number): number {
  return down(n + 1) + 1;
}
export const deep = down(0);
\`\`\`

\`\`\`ts {#after}
import {deep} from 'cell:deep';

export const after = deep;
\`\`\`

\`\`\`ts {#beside}
export const beside = 7;
\`\`\`
`;

// Finish the safe producer before freezing so the watchdog holds only `deep`.
const FROZEN_NOTEBOOK = `---
typerion: 1
title: Frozen
---

\`\`\`ts {#beside}
export const beside = 7;
\`\`\`

\`\`\`ts {#deep}
import {beside} from 'cell:beside';

function spin(): Promise<void> {
  return Promise.resolve().then(spin);
}
void spin();
export const deep = beside;
\`\`\`

\`\`\`ts {#after}
import {deep} from 'cell:deep';

export const after = deep;
\`\`\`
`;

/*
 * Tests.
 */

test('a cell that overflows its stack fails on its own, skips what reads it, and leaves the rest', async ({
  page
}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openNotebookText(page, 'runaway.typerion.md', NOTEBOOK);
  await page.getByRole('button', {name: 'Run cell after', exact: true}).click();
  const deep = page.getByRole('article', {name: 'Cell deep', exact: true});
  const after = page.getByRole('article', {name: 'Cell after', exact: true});
  await expect(deep).toContainText(/Maximum call stack|too much recursion/, {timeout: RUN_MS});
  await expect(after).toContainText(/Skipped because\s*(cell )?deep\s*did not finish/);
  await expect(after.locator('header [role="status"][title]')).not.toHaveAttribute('title', /^Ran in/);
  // The runtime survived the overflow: a cell that reads neither still runs.
  await page.getByRole('button', {name: 'Run cell beside', exact: true}).click();
  const beside = page.getByRole('article', {name: 'Cell beside', exact: true});
  await expect(beside.locator('header [role="status"][title]')).toHaveAttribute('title', /^Ran in \d+ ms$/, {
    timeout: RUN_MS
  });
  expect(errors).toEqual([]);
});

for (const cpuRate of CPU_RATES) {
  test(`a notebook whose last visit froze opens without that cell and runs the rest (${cpuRate}× CPU slowdown)`, async ({
    page,
    context
  }) => {
    const session = await context.newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', {rate: cpuRate});
    await openNotebookText(page, 'frozen.typerion.md', FROZEN_NOTEBOOK);
    const url = page.url();
    // Clock updates would need the frozen frame to answer. The watchdog owns the persisted hold.
    await expect(page.getByRole('article', {name: 'Cell deep', exact: true})).toContainText(LOST_NOTICE, {
      timeout: RUN_MS
    });
    await page.close({runBeforeUnload: false});
    const reopened = await context.newPage();
    const reopenedSession = await context.newCDPSession(reopened);
    await reopenedSession.send('Emulation.setCPUThrottlingRate', {rate: cpuRate});
    await reopened.goto(url);
    const deep = reopened.getByRole('article', {name: 'Cell deep', exact: true});
    await expect(deep).toContainText(FROZEN_NOTICE, {timeout: RUN_MS});
    await expect(deep.getByRole('button', {name: 'Run cell deep', exact: true})).toBeVisible();
    await expect(reopened.getByRole('article', {name: 'Cell after', exact: true})).toContainText(
      /Waiting.*deep/s
    );
    await expect(
      reopened
        .getByRole('article', {name: 'Cell beside', exact: true})
        .locator('header [role="status"][title]')
    ).toHaveAttribute('title', /^Ran in \d+ ms$/, {timeout: RUN_MS});
    await choosePreview(reopened);
    await expect(reopened.getByRole('listitem', {name: 'Cell deep', exact: true})).toContainText(
      FROZEN_NOTICE
    );
  });
}

test('a silent frame restarts without its executing cell and holds it on the next visit', async ({page}) => {
  const silent = NOTEBOOK.replace(
    'function down(n: number): number {\n  return down(n + 1) + 1;\n}\nexport const deep = down(0);',
    'await new Promise<void>(() => {});\nexport const deep = 0;'
  );
  await openNotebookText(page, 'silent.typerion.md', silent);
  const deep = page.getByRole('article', {name: 'Cell deep', exact: true});
  await expect(deep.locator('header [role="status"][title]')).toHaveAttribute('title', 'Running…', {
    timeout: RUN_MS
  });
  const runtime = page.frames().find(frame => new URL(frame.url()).pathname === '/runtime.html');
  if (runtime === undefined) {
    throw new Error('The executing notebook must have its runtime frame.');
  }
  await runtime.goto('about:blank');
  await expect(deep).toContainText(LOST_NOTICE, {timeout: RUN_MS});
  await expect(deep.getByRole('button', {name: 'Run cell deep', exact: true})).toBeVisible();
  await expect(page.getByRole('article', {name: 'Cell after', exact: true})).toContainText(/Waiting.*deep/s);
  await expect(
    page.getByRole('article', {name: 'Cell beside', exact: true}).locator('header [role="status"][title]')
  ).toHaveAttribute('title', /^Ran in \d+ ms$/, {timeout: RUN_MS});
  await choosePreview(page);
  const held = page.getByRole('listitem', {name: 'Cell deep', exact: true});
  await expect(held).toContainText(LOST_NOTICE);
  await expect(held.getByRole('button', {name: 'Run again cell deep', exact: true})).toBeVisible();
  await page
    .getByRole('radiogroup', {name: 'Mode', exact: true})
    .getByRole('radio', {name: 'Edit', exact: true})
    .click();
  await page.reload();
  await expect(page.getByRole('article', {name: 'Cell deep', exact: true})).toContainText(FROZEN_NOTICE, {
    timeout: RUN_MS
  });
  await choosePreview(page);
  await expect(page.getByRole('listitem', {name: 'Cell deep', exact: true})).toContainText(FROZEN_NOTICE);
});

test('a stale record is taken once and a pressed Run releases its held cell and readers', async ({page}) => {
  const safe = NOTEBOOK.replace('export const deep = down(0);', 'export const deep = 2;');
  await openNotebookText(page, 'retry.typerion.md', safe);
  await expect(
    page.getByRole('article', {name: 'Cell beside', exact: true}).locator('header [role="status"][title]')
  ).toHaveAttribute('title', /^Ran in \d+ ms$/, {timeout: RUN_MS});
  await page.evaluate(() => {
    localStorage.setItem(
      `typerion:running:${encodeURIComponent(location.pathname)}:gone`,
      JSON.stringify({cells: ['deep'], stamp: 0})
    );
  });
  await page.reload();
  const deep = page.getByRole('article', {name: 'Cell deep', exact: true});
  await expect(deep).toContainText(FROZEN_NOTICE, {timeout: RUN_MS});
  const after = page.getByRole('article', {name: 'Cell after', exact: true});
  await expect(after).toContainText(/Waiting.*deep/s);
  await deep.getByRole('button', {name: 'Run cell deep', exact: true}).click();
  await expect(deep.locator('header [role="status"][title]')).toHaveAttribute('title', /^Ran in \d+ ms$/, {
    timeout: RUN_MS
  });
  await expect(after.locator('header [role="status"][title]')).toHaveAttribute('title', /^Ran in \d+ ms$/, {
    timeout: RUN_MS
  });
  await expect(deep).not.toContainText(FROZEN_NOTICE);
  await page.reload();
  await expect(
    page.getByRole('article', {name: 'Cell deep', exact: true}).locator('header [role="status"][title]')
  ).toHaveAttribute('title', /^Ran in \d+ ms$/, {timeout: RUN_MS});
});
