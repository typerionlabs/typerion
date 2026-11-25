import {readFile} from 'node:fs/promises';

import type {JSHandle, Locator, Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const FRAMEWORKS = ['react', 'dom', 'vue', 'solid', 'lit'] as const;
const START_LEVEL = 64;
const SLIDER_LEVEL = 80;
const RUN_MS = 60_000;
const NOTEBOOK_URL = new URL(
  '../../../packages/library/src/notebooks/frameworks.typerion.md',
  import.meta.url
);
const BODY_RUNS = Object.fromEntries(FRAMEWORKS.map(name => [name, 1]));

/*
 * Tests.
 */

test('every framework writes the shared slider back and follows it without restarting its body', async ({
  page
}, testInfo) => {
  test.setTimeout(RUN_MS * 2);
  await openNotebookText(page, 'frameworks.typerion.md', await readFrameworkNotebook());
  await expectMeters(page, START_LEVEL);

  const runtime = page.frameLocator('iframe[title="Notebook runtime"]').locator('html');
  const originalBodyRuns = await runtime.evaluateHandle(() => {
    const realm = globalThis as typeof globalThis & {frameworkBodyRuns?: Record<string, number>};
    if (realm.frameworkBodyRuns === undefined) {
      throw new Error('The framework cells did not publish their module-body execution counts.');
    }
    return realm.frameworkBodyRuns;
  });
  await expectBodyRuns(runtime, originalBodyRuns);

  const slider = page
    .getByRole('article', {name: 'Cell level', exact: true})
    .getByRole('slider', {name: 'Level', exact: true});
  await expect(slider).toHaveValue(String(START_LEVEL));

  for (const [index, name] of FRAMEWORKS.entries()) {
    const frame = page.locator(`iframe[title="View of cell ${name}"]`);
    const button = frame.contentFrame().getByRole('button', {name: 'Halve', exact: true});
    await waitForViewInput(frame, button);
    await button.click();
    const level = START_LEVEL / 2 ** (index + 1);
    await expectMeters(page, level);
    await expect(slider).toHaveValue(String(level));
    await expectBodyRuns(runtime, originalBodyRuns);
    const counter = frame.contentFrame().getByRole('button', {name: `Count: ${index}`, exact: true});
    await waitForViewInput(frame, counter);
    await counter.click();
    for (const framework of FRAMEWORKS) {
      await expect(
        page.frameLocator(`iframe[title="View of cell ${framework}"]`).getByRole('button', {
          name: `Count: ${index + 1}`,
          exact: true
        })
      ).toBeVisible();
    }
    await expectMeters(page, level);
    await expectBodyRuns(runtime, originalBodyRuns);
  }

  await slider.fill(String(SLIDER_LEVEL));
  await expectMeters(page, SLIDER_LEVEL);
  await expect(slider).toHaveValue(String(SLIDER_LEVEL));
  await expectBodyRuns(runtime, originalBodyRuns);
  await page.screenshot({path: testInfo.outputPath('frameworks.png'), fullPage: true});
  await originalBodyRuns.dispose();
});

/*
 * Helpers.
 */

/** @sideEffect Scrolls the real frame and waits for its button to fit the content viewport. */
async function waitForViewInput(frame: Locator, button: Locator): Promise<void> {
  await frame.scrollIntoViewIfNeeded();
  await expect
    .poll(
      () =>
        button.evaluate(element => {
          const box = element.getBoundingClientRect();
          return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
        }),
      {timeout: RUN_MS}
    )
    .toBe(true);
}

/** @sideEffect Reads the real locked notebook and adds only module-body execution witnesses. */
async function readFrameworkNotebook(): Promise<string> {
  const text = await readFile(NOTEBOOK_URL, 'utf8');
  return FRAMEWORKS.reduce((source, name) => {
    const fence = `\`\`\`ts {#${name} read="code output"}\n`;
    if (!source.includes(fence)) {
      throw new Error(`The frameworks notebook has no expected ${name} cell fence.`);
    }
    const probe = `const frameworkRealm = globalThis as typeof globalThis & {frameworkBodyRuns?: Record<string, number>};
frameworkRealm.frameworkBodyRuns = {
  ...frameworkRealm.frameworkBodyRuns,
  ${name}: (frameworkRealm.frameworkBodyRuns?.${name} ?? 0) + 1
};
`;
    return source.replace(fence, `${fence}${probe}`);
  }, text);
}

/** @sideEffect Reads each real framework's rendered value and inline bar width. */
async function readMeters(page: Page) {
  return Promise.all(
    FRAMEWORKS.map(async name => {
      const view = page.frameLocator(`iframe[title="View of cell ${name}"]`);
      return {
        name,
        value: await view.locator('output').innerText(),
        width: await view.locator('.bar').evaluate(bar => (bar as HTMLElement).style.width)
      };
    })
  );
}

/** @sideEffect Waits for every framework to render the shared value, not just the one clicked. */
async function expectMeters(page: Page, level: number): Promise<void> {
  await expect
    .poll(() => readMeters(page), {timeout: RUN_MS})
    .toEqual(FRAMEWORKS.map(name => ({name, value: String(level), width: `${level}%`})));
}

/**
 * @sideEffect Checks body counts and witness identity so a runtime reset cannot hide reruns.
 */
async function expectBodyRuns(
  runtime: Locator,
  originalBodyRuns: JSHandle<Record<string, number>>
): Promise<void> {
  const observed = await runtime.evaluate((_, original) => {
    const realm = globalThis as typeof globalThis & {frameworkBodyRuns?: Record<string, number>};
    return {isOriginal: realm.frameworkBodyRuns === original, runs: realm.frameworkBodyRuns};
  }, originalBodyRuns);
  expect(observed).toEqual({isOriginal: true, runs: BODY_RUNS});
}
