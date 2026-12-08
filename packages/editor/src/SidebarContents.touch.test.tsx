import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {LinkProvider} from '@typerionlabs/ui';
import {beforeEach, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import type {RenderResult} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';
import type {CDPSession, Locator} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {resetBrowserStore} from '#/browserStore.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import {OpenNotebookRow} from '#/OpenNotebookRow.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {SIDEBAR_CHROME} from '#/shellScript.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const PHONE = {width: 320, height: 720};
const REFUSAL = 'This host cannot keep another notebook just now.';

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

const LONG_TITLE = 'Why everything becomes a bell curve with enough independent observations';

/** Past React Aria's press fallback when a finger lifts without a native click. */
const PRESS_FALLBACK_MS = 150;

/** The native Sheet's resting-edge allowance, shared by the app's sidebar fixture. */
const SHEET_EDGE_TOLERANCE_PX = 1;

/*
 * Tests.
 */

beforeEach(resetBrowserStore);

test('a coarse refusal stays explained and prevents creation or a picker', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const previousViewport = {width: window.innerWidth, height: window.innerHeight};
  const previousStoredChoice = localStorage.getItem(SIDEBAR_CHROME.storageKey);
  const previousChoice = document.documentElement.dataset.sidebar;
  const store = createBrowserStore();
  const before = await store.list();
  const priorIds = new Set(before.map(notebook => notebook.id));
  const listeners = new Set<() => void>();
  const policy: {refusal: string | undefined} = {refusal: REFUSAL};
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...memory,
    store: {
      ...store,
      readCreationRefusal: () => policy.refusal,
      subscribe: notify => {
        listeners.add(notify);
        const unsubscribe = store.subscribe(notify);
        return () => {
          listeners.delete(notify);
          unsubscribe();
        };
      }
    }
  };
  const queryClient = new QueryClient();
  const protocol = cdp();
  let screen: RenderResult | undefined;
  let hasOpenedPicker = false;
  const onPicker = (): void => {
    hasOpenedPicker = true;
  };
  onTestFinished(async () => {
    await screen?.unmount();
    queryClient.clear();
    protocol.off('Page.fileChooserOpened', onPicker);
    await protocol.send('Page.setInterceptFileChooserDialog', {enabled: false});
    for (const notebook of await store.list()) {
      if (!priorIds.has(notebook.id)) {
        await store.remove(notebook.id);
      }
    }
    if (previousStoredChoice === null) {
      localStorage.removeItem(SIDEBAR_CHROME.storageKey);
    } else {
      localStorage.setItem(SIDEBAR_CHROME.storageKey, previousStoredChoice);
    }
    if (previousChoice === undefined) {
      delete document.documentElement.dataset.sidebar;
    } else {
      document.documentElement.dataset.sidebar = previousChoice;
    }
    await page.viewport(previousViewport.width, previousViewport.height);
  });
  await page.viewport(PHONE.width, PHONE.height);
  localStorage.setItem(SIDEBAR_CHROME.storageKey, 'closed');
  document.documentElement.dataset.sidebar = 'closed';
  await protocol.send('Page.enable');
  protocol.on('Page.fileChooserOpened', onPicker);
  // Observe the browser's real picker request without leaving an operating-system dialog open.
  await protocol.send('Page.setInterceptFileChooserDialog', {enabled: true});
  screen = await render(<Route host={host} queryClient={queryClient} />);
  expect(matchMedia('(hover: none) and (pointer: coarse)').matches).toBe(true);
  const homeHeading = screen.getByRole('heading', {
    name: host.paths.home,
    exact: true,
    includeHidden: true
  });

  const home = screen.getByRole('main');
  await pressRefused(
    home.getByRole('button', {name: 'New notebook', exact: true}),
    home.getByText(REFUSAL, {exact: true}),
    protocol
  );
  await tapFinger(screen.getByRole('button', {name: 'Show sidebar', exact: true}).element(), protocol);
  const drawer = screen.getByRole('dialog', {name: 'Your notebooks', exact: true});
  await expect.element(drawer).toBeVisible();
  await expect
    .poll(() => {
      const dialog = drawer.element();
      return (
        dialog.closest('[data-entering], [data-exiting]') === null &&
        Math.abs(dialog.getBoundingClientRect().left) < SHEET_EDGE_TOLERANCE_PX
      );
    })
    .toBe(true);
  for (const name of ['New notebook', 'Open notebook']) {
    await pressRefused(
      drawer.getByRole('button', {name, exact: true}),
      drawer.getByText(REFUSAL, {exact: true}),
      protocol
    );
  }
  vi.advanceTimersByTime(PRESS_FALLBACK_MS);
  expect(hasOpenedPicker).toBe(false);
  expect(await store.list()).toEqual(before);
  await expect.element(homeHeading).toBeInTheDocument();
  vi.useRealTimers();

  policy.refusal = undefined;
  for (const notify of listeners) {
    notify();
  }
  const open = drawer.getByRole('button', {name: 'Open notebook', exact: true});
  await expect.element(open).not.toHaveAttribute('aria-disabled', 'true');
  await expect.element(drawer.getByText(REFUSAL, {exact: true})).not.toBeInTheDocument();
  await tapFinger(open.element(), protocol);
  await expect.poll(() => hasOpenedPicker).toBe(true);
  expect(await store.list()).toEqual(before);
  await expect.element(homeHeading).toBeInTheDocument();
});

test.each(['/learn', '/'])('the brand leaves %s for home and dismisses the touch sheet', async pathname => {
  const previousViewport = {width: window.innerWidth, height: window.innerHeight};
  const queryClient = new QueryClient();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host = {...base, paths: {...base.paths, resolveHome: () => '/'}};
  host.navigate(pathname);
  onTestFinished(async () => {
    queryClient.clear();
    await page.viewport(previousViewport.width, previousViewport.height);
  });
  await page.viewport(390, 844);
  const screen = await render(<Route host={host} queryClient={queryClient} />);
  expect(matchMedia('(hover: none) and (pointer: coarse)').matches).toBe(true);
  const protocol = cdp();
  await tapFinger(screen.getByRole('button', {name: 'Show sidebar', exact: true}).element(), protocol);
  const drawer = screen.getByRole('dialog', {name: 'Your notebooks', exact: true, includeHidden: true});
  await expect
    .poll(() => {
      const dialog = drawer.element();
      return (
        dialog.closest('[data-entering], [data-exiting]') === null &&
        Math.abs(dialog.getBoundingClientRect().left) < SHEET_EDGE_TOLERANCE_PX
      );
    })
    .toBe(true);
  const dialog = drawer.element();
  await tapFinger(drawer.getByRole('link', {name: 'Typerion', exact: true}).element(), protocol);
  await expect.poll(() => dialog.isConnected).toBe(false);
  await expect.element(screen.getByRole('heading', {name: '/', exact: true})).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'Show sidebar', exact: true})).toHaveFocus();
});

test('touch rows lead with status and keep an independent trailing menu target', async () => {
  const previousViewport = {width: window.innerWidth, height: window.innerHeight};
  const queryClient = new QueryClient();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...base,
    slots: {notebookMenuActions: () => []},
    notebookGroups: [
      {
        key: 'account',
        label: 'Cloud',
        ownerKey: undefined,
        edit: base.paths.edit,
        store: base.store,
        initialNotebooks: [
          {
            id: SAMPLE_ID,
            title: LONG_TITLE,
            editedAt: 0,
            status: {label: 'Published.', tone: 'accent'}
          },
          {id: 'without-status', title: 'Notebook', editedAt: 0}
        ]
      }
    ]
  };
  onTestFinished(async () => {
    queryClient.clear();
    await page.viewport(previousViewport.width, previousViewport.height);
  });
  await page.viewport(PHONE.width, PHONE.height);
  const screen = await render(<Route host={host} queryClient={queryClient} />);
  const protocol = cdp();
  await tapFinger(screen.getByRole('button', {name: 'Show sidebar', exact: true}).element(), protocol);
  const drawer = screen.getByRole('dialog', {name: 'Your notebooks', exact: true});
  await expect
    .poll(() => Math.abs(drawer.element().getBoundingClientRect().left))
    .toBeLessThan(SHEET_EDGE_TOLERANCE_PX);
  const link = drawer.getByRole('link', {name: LONG_TITLE, exact: true});
  const trigger = drawer.getByRole('button', {name: `More for ${LONG_TITLE}`, exact: true});
  const row = link.element().closest('li')!;
  const dot = row.querySelector<HTMLElement>('[data-tone]')!;
  await expect.element(dot).toBeVisible();
  await expect.element(trigger).toBeVisible();
  await expect.element(link).toHaveAccessibleDescription('Published.');
  const titleBounds = link.element().getBoundingClientRect();
  const dotBounds = dot.getBoundingClientRect();
  const menuBounds = trigger.element().getBoundingClientRect();
  expect(dotBounds.right).toBeLessThanOrEqual(titleBounds.left);
  expect(titleBounds.right).toBeLessThanOrEqual(menuBounds.left);
  expect(
    drawer.getByRole('link', {name: 'Notebook', exact: true}).element().getBoundingClientRect().left
  ).toBe(titleBounds.left);
  const reach = getComputedStyle(trigger.element(), '::after');
  const targetLeft = menuBounds.left + parseFloat(reach.left);
  const targetWidth = menuBounds.width - parseFloat(reach.left) - parseFloat(reach.right);
  const targetHeight = menuBounds.height - parseFloat(reach.top) - parseFloat(reach.bottom);
  expect(targetWidth).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(targetHeight).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(dotBounds.right).toBeLessThanOrEqual(targetLeft);
  expect(titleBounds.right).toBeLessThanOrEqual(targetLeft);
  expect(document.elementFromPoint(targetLeft + 1, menuBounds.top + menuBounds.height / 2)).toBe(
    trigger.element()
  );
  expect(titleBounds.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(row.scrollWidth).toBe(row.clientWidth);
  expect(link.element().contains(trigger.element())).toBe(false);
  const resting = getComputedStyle(row).backgroundImage;
  const backgrounds = new Set<string>();
  const recordBackground = (): void => {
    backgrounds.add(getComputedStyle(row).backgroundImage);
  };
  const pressEvents = ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click'];
  for (const event of pressEvents) {
    row.addEventListener(event, recordBackground, true);
  }
  onTestFinished(() => {
    for (const event of pressEvents) {
      row.removeEventListener(event, recordBackground, true);
    }
  });
  await tapFinger(trigger.element(), protocol, async () => {
    await expect.element(trigger).toHaveAttribute('data-pressed');
    expect(getComputedStyle(trigger.element()).backgroundImage).not.toBe('none');
    expect(getComputedStyle(row).backgroundImage).toBe(resting);
  });
  await expect.element(screen.getByRole('menuitem', {name: 'Delete…', exact: true})).toBeVisible();
  expect([...backgrounds]).toEqual([resting]);
  await expect.element(screen.getByRole('heading', {name: host.paths.home, exact: true})).toBeInTheDocument();
  await expect.element(dot).toBeVisible();
  expect(link.element().getBoundingClientRect().toJSON()).toEqual(titleBounds.toJSON());
  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await tapFinger(link.element(), protocol, async () => {
    await expect.element(link).toHaveAttribute('data-pressed');
    expect(getComputedStyle(row).backgroundImage).not.toBe(resting);
  });
  await expect
    .element(screen.getByRole('heading', {name: host.paths.edit(SAMPLE_ID), exact: true}))
    .toBeVisible();
  await expect.element(drawer).not.toBeInTheDocument();
});

/*
 * Helpers.
 */

function Route({host, queryClient}: {host: EditorHost; queryClient: QueryClient}) {
  const pathname = host.usePathname();
  const currentId = pathname.split('/')[2];
  return (
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={currentId}>
          <PageFrame title="Notebooks" heading={<h1>{pathname}</h1>}>
            <OpenNotebookRow host={host} />
          </PageFrame>
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
}

/** @sideEffect Presses the unavailable production control with a trusted finger. */
async function pressRefused(control: Locator, reason: Locator, protocol: CDPSession): Promise<void> {
  await expect.element(control).toHaveAttribute('aria-disabled', 'true');
  await expect.element(control).not.toHaveAttribute('disabled');
  await expect.element(control).toHaveAccessibleDescription(REFUSAL);
  await expect.element(reason).toBeVisible();
  expect(Number(getComputedStyle(control.element()).opacity)).toBeLessThan(1);
  await tapFinger(control.element(), protocol);
  await expect.element(reason).toBeVisible();
}

/** @sideEffect Sends trusted touch input in the runner window's coordinates. */
async function tapFinger(
  element: Element,
  protocol: CDPSession,
  whilePressed?: () => Promise<void>
): Promise<void> {
  const box = element.getBoundingClientRect();
  const point = {x: box.left + box.width / 2, y: box.top + box.height / 2};
  const frame = window.frameElement?.getBoundingClientRect();
  let touch = point;
  if (frame !== undefined) {
    const scale = frame.width / window.innerWidth;
    touch = {x: frame.left + point.x * scale, y: frame.top + point.y * scale};
  }
  try {
    await protocol.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [touch]});
    await whilePressed?.();
  } finally {
    await protocol.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  }
}
