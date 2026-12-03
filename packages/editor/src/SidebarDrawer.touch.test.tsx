import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {LinkProvider} from '@typerionlabs/ui';
import {tapFinger} from '@typerionlabs/ui/testing/pointer';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {createMemoryHost} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {SIDEBAR_CHROME} from '#/shellScript.ts';

/*
 * Constants.
 */

const LONG_TITLE = 'Copy of How long will I wait at the checkout with this queue??';
const VIEWPORTS = [
  {width: 320, height: 800},
  {width: 360, height: 800},
  {width: 412, height: 915},
  {width: 430, height: 915}
];
const SWIPE_CLOSES = 30;
const SWIPE_TIMEOUT_MS = 120_000;
const TRANSITION_TIMEOUT_MS = 5000;

/*
 * Tests.
 */

test.each(VIEWPORTS)('long notebook rows fit the touch sheet at $width px', async viewport => {
  const screen = await renderDrawer(viewport);
  const dialog = screen.getByRole('dialog', {name: 'Your notebooks', exact: true});
  const title = dialog.getByRole('link', {name: LONG_TITLE, exact: true}).element();
  const menu = dialog.getByRole('button', {name: `More for ${LONG_TITLE}`, exact: true}).element();
  const row = title.closest('li');
  if (row === null) {
    throw new Error('The notebook has no sidebar row.');
  }
  expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
  expect(getComputedStyle(title).textOverflow).toBe('ellipsis');
  expect(title.getBoundingClientRect().right).toBeLessThanOrEqual(menu.getBoundingClientRect().left);
  expect(menu.getBoundingClientRect().right).toBeLessThanOrEqual(row.getBoundingClientRect().right);
  for (let element: HTMLElement | null = row; element !== null; element = element.parentElement) {
    expect(element.scrollWidth, element.tagName).toBeLessThanOrEqual(element.clientWidth);
    if (element === dialog.element()) {
      break;
    }
  }
});

test.each(VIEWPORTS.slice(1, 3))(
  '30 mixed swipe-closes stay closed at $width px and preserve focus and page scrolling',
  {timeout: SWIPE_TIMEOUT_MS},
  async viewport => {
    const screen = await renderDrawer(viewport);
    const dialog = screen.getByRole('dialog', {name: 'Your notebooks', exact: true});
    const toggle = screen.getByRole('button', {name: 'Show sidebar', exact: true});
    const pageScroll = window.scrollY;
    for (let attempt = 0; attempt < SWIPE_CLOSES; attempt += 1) {
      const content = dialog.element();
      expect(content.contains(document.activeElement)).toBe(true);
      const title = dialog.getByRole('link', {name: LONG_TITLE, exact: true}).element();
      const row = title.getBoundingClientRect();
      const y = attempt % 2 === 0 ? row.top + row.height / 2 : viewport.height / 2;
      await swipeClosed({x: viewport.width * 0.8, y}, attempt % 3 === 0 ? 'slow' : 'fast');
      await expect.element(dialog, {timeout: TRANSITION_TIMEOUT_MS}).not.toBeInTheDocument();
      await expect.element(toggle).toHaveFocus();
      expect(window.scrollY).toBe(pageScroll);
      await nextPaint();
      await nextPaint();
      await expect.element(dialog).not.toBeInTheDocument();
      if (attempt < SWIPE_CLOSES - 1) {
        await tapFinger(toggle.element());
        await waitForDrawer(dialog);
      }
    }
    await swipeClosed({x: viewport.width / 2, y: viewport.height * 0.8}, 'vertical');
    await expect.poll(() => window.scrollY).toBeGreaterThan(pageScroll);
    window.scrollTo(0, 0);
    await tapFinger(toggle.element());
    await waitForDrawer(dialog);
    const lockedAt = window.scrollY;
    await swipeClosed({x: viewport.width / 2, y: viewport.height * 0.8}, 'vertical');
    expect(window.scrollY).toBe(lockedAt);
  }
);

/*
 * Helpers.
 */

/** @sideEffect Waits for the next rendered gesture frame. */
async function nextPaint(): Promise<void> {
  const {promise, resolve} = createDeferred<void>();
  requestAnimationFrame(() => resolve(undefined));
  await promise;
}

/** @sideEffect Sends a native swipe, pacing its velocity by rendered frames. */
async function swipeClosed(from: {x: number; y: number}, pace: 'fast' | 'slow' | 'vertical'): Promise<void> {
  const protocol = cdp();
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
  const steps = pace === 'slow' ? 24 : 8;
  const to = pace === 'vertical' ? {x: from.x, y: window.innerHeight * 0.25} : {x: 4, y: from.y};
  const pointAt = (along: number) => ({
    x: (frame?.left ?? 0) + (from.x + (to.x - from.x) * along) * scale,
    y: (frame?.top ?? 0) + (from.y + (to.y - from.y) * along) * scale
  });
  await protocol.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [pointAt(0)]});
  try {
    for (let step = 1; step <= steps; step += 1) {
      await nextPaint();
      await protocol.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [pointAt(step / steps)]
      });
    }
  } finally {
    await protocol.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  }
}

/** @sideEffect Waits for native entry to finish before another gesture. */
async function waitForDrawer(dialog: Locator): Promise<void> {
  await expect
    .poll(() => {
      const content = dialog.element();
      return (
        content.closest('[data-entering]') === null && Math.abs(content.getBoundingClientRect().left) < 1
      );
    })
    .toBe(true);
}

/** @sideEffect Opens the actual shell drawer with a long browser-owned notebook. */
async function renderDrawer(viewport: {width: number; height: number}) {
  const previousViewport = {width: window.innerWidth, height: window.innerHeight};
  const previousStored = localStorage.getItem(SIDEBAR_CHROME.storageKey);
  const previousChoice = document.documentElement.dataset.sidebar;
  const queryClient = new QueryClient();
  onTestFinished(async () => {
    queryClient.clear();
    if (previousStored === null) {
      localStorage.removeItem(SIDEBAR_CHROME.storageKey);
    } else {
      localStorage.setItem(SIDEBAR_CHROME.storageKey, previousStored);
    }
    if (previousChoice === undefined) {
      delete document.documentElement.dataset.sidebar;
    } else {
      document.documentElement.dataset.sidebar = previousChoice;
    }
    await page.viewport(previousViewport.width, previousViewport.height);
  });
  await page.viewport(viewport.width, viewport.height);
  localStorage.setItem(SIDEBAR_CHROME.storageKey, 'closed');
  document.documentElement.dataset.sidebar = 'closed';
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const notebooks = [{id: 'long', title: LONG_TITLE, editedAt: 0}];
  const host = {
    ...base,
    notebookGroups: [
      {
        key: 'browser',
        label: 'Browser',
        ownerKey: undefined,
        edit: base.paths.edit,
        initialNotebooks: notebooks,
        store: {...base.store, list: async () => notebooks}
      }
    ]
  };
  const screen = await render(
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={undefined}>
          <PageFrame title="Notebooks" heading={<h1>Notebooks</h1>}>
            <div style={{height: '300vh'}}>Notebook page</div>
          </PageFrame>
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
  await tapFinger(screen.getByRole('button', {name: 'Show sidebar', exact: true}).element());
  const dialog = screen.getByRole('dialog', {name: 'Your notebooks', exact: true});
  await waitForDrawer(dialog);
  return screen;
}
