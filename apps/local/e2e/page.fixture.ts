import type {Page} from '@playwright/test';

/*
 * Helpers.
 */

/** @sideEffect Opens `path`, and waits until its page has hydrated. */
export async function gotoHydrated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await waitForHydration(page);
}

/** Waits for React's handlers, so a press tests the app rather than the network. */
export async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const control = document.querySelector('nav button');
    // React tags each element it hydrates with its own properties.
    return control !== null && Object.keys(control).some(key => key.startsWith('__reactProps'));
  });
}
