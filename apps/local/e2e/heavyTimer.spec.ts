import type {Locator} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/** The checker's first load and a cold sandbox's first run. */
const RUN_MS = 60_000;
const APP_ANSWER_MS = 1000;
const TIMER_DELAY_MS = 1;
const CALLBACK_WORK_MS = 50;

const NOTEBOOK = `---
typerion: 1
title: Busy
summary: A timer keeps its sandbox busy while the app and an independent cell answer.
---

\`\`\`ts {#busy}
const timerState = {ticks: 0};
(globalThis as typeof globalThis & {heavyTimer: typeof timerState}).heavyTimer = timerState;
setInterval(() => {
  const end = performance.now() + ${CALLBACK_WORK_MS};
  while (performance.now() < end) {}
  timerState.ticks += 1;
}, ${TIMER_DELAY_MS});
export const busy = 1;
\`\`\`

\`\`\`ts {#beside}
const realm = globalThis as typeof globalThis & {besideRuns?: number};
realm.besideRuns = (realm.besideRuns ?? 0) + 1;
export const beside = realm.besideRuns;
\`\`\`
`;

/*
 * Tests.
 */

// A frame must answer promptly while the sandbox is busy, not merely answer eventually.
test('with a heavy 1 ms timer, the app keeps answering', {tag: '@timing'}, async ({page}, testInfo) => {
  test.setTimeout(RUN_MS * 2);
  await openNotebookText(page, 'busy.typerion.md', NOTEBOOK);
  const beside = page.getByRole('article', {name: 'Cell beside'}).getByRole('group', {name: 'Exports'});
  await expect(beside).toContainText('beside', {timeout: RUN_MS});
  const runtime = page.frameLocator('iframe[title="Notebook runtime"]').locator('html');
  await expect.poll(async () => (await readProbe(runtime)).ticks).toBeGreaterThan(0);
  const initial = await readProbe(runtime);

  await page.getByRole('button', {name: 'Run cell beside', exact: true}).click();
  await expect(beside.getByText(String(initial.besideRuns + 1), {exact: true})).toBeVisible({
    timeout: RUN_MS
  });
  await expect.poll(async () => (await readProbe(runtime)).ticks).toBeGreaterThan(0);
  const beforeFrame = await readProbe(runtime);

  // The page fixture closes the runtime after the proof, leaving the busy timer active throughout it.
  const askedAt = Date.now();
  await page.evaluate(() => {
    const frame = Promise.withResolvers<number>();
    requestAnimationFrame(frame.resolve);
    return frame.promise;
  });
  const appAnswerMs = Date.now() - askedAt;
  expect(appAnswerMs).toBeLessThan(APP_ANSWER_MS);
  await expect.poll(async () => (await readProbe(runtime)).ticks).toBeGreaterThan(beforeFrame.ticks);
  const afterFrame = await readProbe(runtime);
  await testInfo.attach('responsiveness', {
    body: JSON.stringify({
      appAnswerMs,
      ticksBefore: beforeFrame.ticks,
      ticksAfter: afterFrame.ticks,
      besideRuns: afterFrame.besideRuns
    }),
    contentType: 'application/json'
  });
  await page.screenshot({path: testInfo.outputPath('responsive.png'), fullPage: true});
});

/*
 * Helpers.
 */

/** @sideEffect Reads the real sandbox's timer activity and independent cell execution count. */
function readProbe(runtime: Locator): Promise<{readonly ticks: number; readonly besideRuns: number}> {
  return runtime.evaluate(() => {
    const realm = globalThis as typeof globalThis & {
      readonly heavyTimer?: {readonly ticks: number};
      readonly besideRuns?: number;
    };
    if (realm.heavyTimer === undefined || realm.besideRuns === undefined) {
      throw new Error('The notebook cells did not publish their timer and execution probes.');
    }
    return {ticks: realm.heavyTimer.ticks, besideRuns: realm.besideRuns};
  });
}
