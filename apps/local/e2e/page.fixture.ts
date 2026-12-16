import type {Locator, Page} from '@playwright/test';

import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/**
 * How long a first run may take to start a language's real interpreter and fetch its packages over the
 * network. A loaded machine stretches it several times over.
 */
export const LANGUAGE_LOAD_MS = 180_000;

const SIDEBAR_LABEL = 'Your notebooks';
const DRAFT_EDIT_PATH = /\/drafts\/[a-z2-7]+\/edit$/;
const SHEET_EDGE_TOLERANCE_PX = 1;

/*
 * Helpers.
 */

/** @sideEffect Opens `path`, and waits until its page has hydrated. */
export async function gotoHydrated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await waitForHydration(page);
}

/** @sideEffect Opens `text` as a draft from the start page's Open…, as a person picks a file there. */
export async function openNotebookText(page: Page, name: string, text: string): Promise<void> {
  await gotoHydrated(page, '/');
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({name, mimeType: 'text/markdown', buffer: Buffer.from(text)});
  await expect(page).toHaveURL(DRAFT_EDIT_PATH);
}

/** Waits for React's handlers, so a press tests the app rather than the network. */
export async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const control = document.querySelector('nav button');
    // React tags each element it hydrates with its own properties.
    return control !== null && Object.keys(control).some(key => key.startsWith('__reactProps'));
  });
}

/**
 * Switches the notebook to Preview: through the bar's switch where it shows, or a phone bar's ⋮, which
 * holds it as a choice.
 * @sideEffect Changes the notebook's mode.
 */
export async function choosePreview(page: Page): Promise<void> {
  const modeGroup = page.getByRole('radiogroup', {name: 'Mode', exact: true, includeHidden: true});
  await expect(modeGroup).toBeAttached();
  if (await modeGroup.isVisible()) {
    await modeGroup.getByRole('radio', {name: 'Preview', exact: true}).click();
  } else {
    await page.getByRole('button', {name: 'More actions', exact: true}).click();
    await page.getByRole('menuitemradio', {name: 'Preview', exact: true}).click();
  }
  await expect(page.getByRole('radio', {name: 'Preview', exact: true, includeHidden: true})).toBeChecked();
}

/** @sideEffect Opens the native sidebar surface, waiting for the phone Sheet rather than its early markup. */
export async function openSidebar(page: Page): Promise<Locator> {
  const isPhone = test.info().project.use.isMobile === true;
  const sidebar = isPhone
    ? page.getByRole('dialog', {name: SIDEBAR_LABEL, exact: true})
    : page.getByRole('navigation', {name: SIDEBAR_LABEL, exact: true});
  if (isPhone) {
    await expect(page.locator(`[data-exiting] [role="dialog"][aria-label="${SIDEBAR_LABEL}"]`)).toHaveCount(
      0
    );
  }
  const isOpen = isPhone
    ? await sidebar.isVisible()
    : (await page.locator('html').getAttribute('data-sidebar')) === 'open';
  if (!isOpen) {
    const toggle = page.getByRole('button', {name: 'Show sidebar', exact: true});
    if (isPhone) {
      await toggle.click();
    } else {
      // A loading page's bar gives way to the loaded one's, so the toggle is read once it has a box.
      let box: Awaited<ReturnType<Locator['boundingBox']>> = null;
      await expect
        .poll(async () => {
          box = await toggle.boundingBox();
          return box;
        })
        .not.toBeNull();
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
      await expect(page.locator('html')).toHaveAttribute('data-sidebar', 'open');
    }
  }
  await expect(sidebar).toBeVisible();
  if (isPhone) {
    // Native sheet entry is a scroll, so control actionability must wait for its resting edge.
    await expect
      .poll(() =>
        sidebar.evaluate((dialog, tolerance) => {
          if (dialog.closest('[data-entering], [data-exiting]') !== null) {
            return false;
          }
          const position = dialog.closest('[data-position]')?.getAttribute('data-position');
          if (position !== 'left' && position !== 'right') {
            return false;
          }
          const box = dialog.getBoundingClientRect();
          const distance = position === 'left' ? Math.abs(box.left) : Math.abs(box.right - window.innerWidth);
          return distance < tolerance;
        }, SHEET_EDGE_TOLERANCE_PX)
      )
      .toBe(true);
  }
  return sidebar;
}

/**
 * The notebook's settled save status: its words, or on a phone its state, since a phone hides the words
 * by design.
 */
export function readSavedStatus(page: Page, screen: {readonly isMobile: boolean}): Locator {
  if (screen.isMobile) {
    return page.locator('[data-save-state="saved"]');
  }
  return page.getByText('Saved', {exact: true}).first();
}

/** @sideEffect Waits for rendering to deliver scroll events, then for the browser's `scrollend`. */
export async function waitForStillPage(page: Page): Promise<void> {
  await page.evaluate(() => {
    const settled = Promise.withResolvers<void>();
    requestAnimationFrame(() => requestAnimationFrame(() => settled.resolve()));
    return settled.promise;
  });
  await expect(page.locator('html')).not.toHaveAttribute('data-e2e-scrolling', {
    timeout: test.info().timeout
  });
}

/** @sideEffect Waits for all admitted runs, including superseded work, to leave the scheduler. */
export async function waitForRuntimeIdle(page: Page): Promise<void> {
  await expect(page.frameLocator('iframe[title="Notebook runtime"]').locator('html')).toHaveAttribute(
    'data-runtime-state',
    'idle',
    {timeout: test.info().timeout}
  );
}
