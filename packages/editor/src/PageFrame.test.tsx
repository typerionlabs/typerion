import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {
  chooseTheme,
  Dialog,
  downloadGlyph,
  linkGlyph,
  LINK_COPIED,
  messageGlyph,
  playGlyph,
  shareGlyph,
  useCopyConfirmation,
  Wordmark
} from '@typerionlabs/ui';
import {breakpoints} from '@typerionlabs/ui/breakpoints';
import {useState} from 'react';
import type {ReactNode} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import type {SaveState} from '#/draftSaver.ts';
import {DraftTitleMenu} from '#/DraftTitleMenu.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {PageHeading} from '#/PageHeading.tsx';
import {SaveStatus} from '#/SaveStatus.tsx';
import {ShellContext} from '#/shellContext.ts';
import {ShellLayout} from '#/ShellLayout.tsx';
import {SidebarBrand} from '#/SidebarBrand.tsx';
import {SidebarColumnToggle} from '#/SidebarColumnToggle.tsx';
import {brandRow} from '#/sidebarStyles.ts';
import type {NotebookMode, PageAction, PageFrameProps, PageModes, ShellChrome} from '#/types/chrome.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Types.
 */

type BarKind = 'core' | 'host' | 'host-worded';

type DraftBar = {
  readonly title: string;
  readonly saveState: SaveState;
  readonly kind: BarKind;
  readonly shell: 'alone' | 'in-shell';
  readonly width: number;
};

type BarBoxes = {
  readonly shown: DOMRect;
  readonly title: DOMRect;
  readonly end: {left: number; right: number};
};

/*
 * Constants.
 */

const THEME_STORAGE_KEY = 'typerion:theme';

/** The page's column, its edge padding, and the room above it on a wide window and on a phone. */
const COLUMN_PX = 1200;
const EDGE_PX = 16;
const TOP_PX = 32;
const PHONE_TOP_PX = 20;
const PHONE = {width: 320, height: 700};
const WIDE = {width: 1920, height: 900};

const REM_PX = 16;
const SIDEBAR_BREAKPOINT_PX = Number.parseFloat(breakpoints.sidebar) * REM_PX;

const WIDEST_BAR_REM = 56;

/** A 320 px phone's bar. */
const NARROWEST_BAR_REM = 20;

const WIDTH_WALK_LIMIT_MS = 120_000;

/** Every bar width from the widest down to the narrowest, a rem at a time. */
const BAR_WIDTHS_REM = Array.from(
  {length: WIDEST_BAR_REM - NARROWEST_BAR_REM + 1},
  (_, step) => WIDEST_BAR_REM - step
);

/** A short title, which the bar once showed as "bits", and one far longer than any bar. */
const DRAFT_TITLES = ['Orbits', 'The outer moons of Jupiter and Saturn, measured and compared by size'];

const SHORT_REFUSAL = 'Storage is full.';

const LONG_REFUSAL =
  'This browser refuses to keep notebooks, as a private window may, so nothing typed here is kept.';

const FAILURE_SHORT = 'Not saved';

/** Rounding a browser leaves between boxes that touch. */
const LAYOUT_SLACK_PX = 0.5;

/**
 * Core's own controls, a host's extra icon actions, and the same host actions with their words shown.
 * Both host variants wrap the title in the notebook menu's result anchor.
 */
const DRAFT_CONTROLS: Readonly<Record<BarKind, Pick<PageFrameProps, 'actions' | 'primary'>>> = {
  core: {
    actions: [
      {id: 'download', label: 'Download', glyph: downloadGlyph, onAction: () => undefined},
      {id: 'run', label: 'Run all', glyph: playGlyph, shape: 'icon', onAction: () => undefined}
    ]
  },
  host: {
    actions: [
      {id: 'download', label: 'Download', glyph: downloadGlyph, onAction: () => undefined},
      {id: 'run', label: 'Run all', glyph: playGlyph, shape: 'icon', onAction: () => undefined},
      {id: 'share', label: 'Share', glyph: shareGlyph, shape: 'icon', onAction: () => undefined},
      {id: 'link', label: 'Copy link', glyph: linkGlyph, shape: 'icon', onAction: () => undefined}
    ],
    primary: {id: 'publish', label: 'Publish', onAction: () => undefined}
  },
  'host-worded': {
    actions: [
      {id: 'download', label: 'Download', glyph: downloadGlyph, onAction: () => undefined},
      {id: 'run', label: 'Run all', glyph: playGlyph, shape: 'icon', onAction: () => undefined},
      {id: 'share', label: 'Share', glyph: shareGlyph, onAction: () => undefined},
      {id: 'link', label: 'Copy link', glyph: linkGlyph, onAction: () => undefined}
    ],
    primary: {id: 'publish', label: 'Publish', onAction: () => undefined}
  }
};

/** Edit and Preview, as a draft's bar holds them, with the notebook in Edit. */
const EDITING: PageModes = {mode: 'edit', onModeChange: () => undefined, isDisabled: false};

/** A shell's chrome with its sidebar shut, so the bar starts with the sidebar's toggle as an app's does. */
const SHUT_SHELL: ShellChrome = {
  isSidebarShown: false,
  isDrawerOpen: false,
  mode: 'column',
  toggleSidebar: () => undefined,
  closeDrawer: () => undefined
};

const SAVE_STATES: readonly {readonly name: string; readonly saveState: SaveState}[] = [
  {name: 'a short refusal', saveState: {kind: 'failed', message: SHORT_REFUSAL, retry: 'next-edit'}},
  {name: 'a long refusal', saveState: {kind: 'failed', message: LONG_REFUSAL, retry: 'later'}},
  {name: 'saving', saveState: {kind: 'saving'}},
  {name: 'saved', saveState: {kind: 'saved'}}
];

const BAR_WALKS = SAVE_STATES.flatMap(state =>
  (['core', 'host', 'host-worded'] as const).flatMap(kind =>
    (['alone', 'in-shell'] as const).flatMap(shell =>
      (['light', 'dark'] as const).map(theme => ({...state, kind, shell, theme}))
    )
  )
);

/*
 * Tests.
 */

test('a footer uses the viewport remainder or follows long content with the same page-edge padding', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  for (const viewport of [
    {width: 1440, height: 900},
    {width: 1280, height: 720},
    {width: 1024, height: 768},
    {width: 390, height: 844}
  ]) {
    await page.viewport(viewport.width, viewport.height);
    const screen = await render(
      <PageFrame homeHref="/" title="Guide" footer={<footer>About</footer>}>
        <p>Guide content</p>
      </PageFrame>
    );
    const footer = screen.container.querySelector('footer')!;
    expect(footer).not.toBeNull();
    expect(footer.getBoundingClientRect().bottom).toBe(viewport.height - EDGE_PX);
    expect(document.scrollingElement!.scrollHeight).toBe(document.scrollingElement!.clientHeight);
    await screen.rerender(
      <PageFrame homeHref="/" title="Guide" footer={<footer>About</footer>}>
        <div style={{height: viewport.height, flexShrink: 0}}>Guide content</div>
      </PageFrame>
    );
    const pageBox = screen.container.querySelector('main')!.getBoundingClientRect();
    expect(footer.getBoundingClientRect().bottom).toBe(pageBox.bottom - EDGE_PX);
    expect(document.scrollingElement!.scrollHeight).toBeGreaterThan(viewport.height);
    await screen.unmount();
  }
});

test('a page keeps its column centered on a wide window, with more room above it than on a phone', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  await page.viewport(WIDE.width, WIDE.height);
  const wide = await render(
    <PageFrame homeHref="https://app.example.test" title="Tide tables" heading={<h1>Tide tables</h1>}>
      <p>Today's tides</p>
    </PageFrame>
  );

  expect(readOffset(wide.container, 'h1')).toEqual({
    left: (WIDE.width - COLUMN_PX) / 2 + EDGE_PX,
    top: TOP_PX
  });
  await wide.unmount();

  await page.viewport(PHONE.width, PHONE.height);
  const phone = await render(
    <PageFrame homeHref="https://app.example.test" title="Tide tables" heading={<h1>Tide tables</h1>}>
      <p>Today's tides</p>
    </PageFrame>
  );

  expect(readOffset(phone.container, 'h1')).toEqual({left: EDGE_PX, top: PHONE_TOP_PX});
});

test('a standalone brand has the sidebar brand hover and keyboard focus without moving', async () => {
  const screen = await render(
    <PageFrame homeHref="/" title="Guide">
      Guide content
    </PageFrame>
  );
  const home = screen.getByRole('link', {name: 'Typerion', exact: true});
  const words = home.element().querySelector('[role="img"] > span')!;
  const before = home.element().getBoundingClientRect().toJSON();
  await userEvent.hover(home);
  await expect.poll(() => getComputedStyle(words).textDecorationLine).toBe('underline');
  expect(getComputedStyle(home.element()).cursor).toBe('pointer');
  await userEvent.unhover(home);
  await userEvent.tab();
  await expect.element(home).toHaveFocus();
  expect(getComputedStyle(home.element()).outlineStyle).toBe('solid');
  expect(home.element().getBoundingClientRect().toJSON()).toEqual(before);
});

test('a standalone page renders its title menu in place of the wordmark', async () => {
  const screen = await render(<Frame width={1000} titleMenu={<button>Notebook menu</button>} />);

  await expect.element(screen.getByRole('button', {name: 'Notebook menu'})).toBeInTheDocument();
  await expect.element(screen.getByRole('link', {name: 'Typerion'})).not.toBeInTheDocument();
});

test('a home page can omit its bar title without changing its heading or document title', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const onPageTitleChange = vi.fn();
  const screen = await render(
    <ShellContext value={SHUT_SHELL}>
      <Frame
        width={PHONE.width}
        host={{...host, onPageTitleChange}}
        title="Typerion"
        barTitle="hidden"
        heading={<h1>Typerion</h1>}
      />
    </ShellContext>
  );
  expect(screen.container.querySelector('[data-page-bar]')?.textContent).not.toContain('Typerion');
  await expect.element(screen.getByRole('heading', {name: 'Typerion'})).toBeVisible();
  expect(onPageTitleChange).toHaveBeenCalledWith('Typerion');
  await expect.element(screen.getByRole('button', {name: 'Show sidebar', exact: true})).toBeVisible();
});

test('the home bar brand follows the drawer breakpoint, not the desktop sidebar preference', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  const root = document.documentElement;
  const previousSidebar = root.getAttribute('data-sidebar');
  onTestFinished(async () => {
    if (previousSidebar === null) {
      root.removeAttribute('data-sidebar');
    } else {
      root.setAttribute('data-sidebar', previousSidebar);
    }
    root.removeAttribute('data-sidebar-drawer');
    await page.viewport(previous.width, previous.height);
  });
  const screen = await render(
    <ShellContext value={SHUT_SHELL}>
      <ShellLayout sidebar={<SidebarBrand home="/" />}>
        <Frame width={PHONE.width} title="Typerion" barTitle="brand" />
      </ShellLayout>
    </ShellContext>
  );
  const brand = findElement(screen.container, '[data-page-bar] a');
  for (const width of [
    360,
    430,
    768,
    SIDEBAR_BREAKPOINT_PX - 1,
    SIDEBAR_BREAKPOINT_PX,
    SIDEBAR_BREAKPOINT_PX + 1,
    1024,
    1440
  ]) {
    await page.viewport(width, PHONE.height);
    for (const state of ['closed', 'open']) {
      root.dataset.sidebar = state;
      expect(brand.checkVisibility(), `${width}px, sidebar ${state}`).toBe(width < SIDEBAR_BREAKPOINT_PX);
    }
  }
});

test('the home bar brand stays painted while a phone drawer opens, stands open and closes', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  const root = document.documentElement;
  onTestFinished(async () => {
    root.removeAttribute('data-sidebar-drawer');
    await page.viewport(previous.width, previous.height);
  });
  await page.viewport(390, PHONE.height);
  const screen = await render(
    <ShellContext value={SHUT_SHELL}>
      <ShellLayout sidebar={<SidebarBrand home="/" />}>
        <Frame width={PHONE.width} title="Typerion" barTitle="brand" />
      </ShellLayout>
    </ShellContext>
  );
  const brand = findElement(screen.container, '[data-page-bar] a');
  const isPainted = (): boolean => brand.checkVisibility({visibilityProperty: true, opacityProperty: true});
  for (const state of ['early', 'closing']) {
    root.dataset.sidebarDrawer = state;
    expect(isPainted(), `early drawer ${state}`).toBe(true);
  }
  root.removeAttribute('data-sidebar-drawer');
  await screen.rerender(
    <ShellContext value={{...SHUT_SHELL, mode: 'drawer', isDrawerOpen: true, isSidebarShown: true}}>
      <ShellLayout sidebar={<SidebarBrand home="/" />}>
        <Frame width={PHONE.width} title="Typerion" barTitle="brand" />
      </ShellLayout>
    </ShellContext>
  );
  expect(isPainted(), 'native drawer open').toBe(true);
});

test('home keeps its large heading only above the drawer breakpoint', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  for (const width of [
    360,
    430,
    768,
    SIDEBAR_BREAKPOINT_PX - 1,
    SIDEBAR_BREAKPOINT_PX,
    SIDEBAR_BREAKPOINT_PX + 1,
    1024,
    1440
  ]) {
    await page.viewport(width, 844);
    const screen = await render(
      <ShellContext value={SHUT_SHELL}>
        <Frame
          width={width}
          title="Typerion"
          barTitle="brand"
          heading={
            <PageHeading
              title={<Wordmark size="title" />}
              titleVisibility="sidebar"
              lede="Published notebooks."
              layout="listing"
            />
          }
        />
      </ShellContext>
    );
    const bar = findElement(screen.container, '[data-page-bar]');
    const brand = bar.querySelector('a')!;
    const heading = screen.getByRole('heading', {level: 1}).element();
    const description = heading.parentElement!.querySelector('p')!;
    const isDrawerWidth = width < SIDEBAR_BREAKPOINT_PX;
    expect(brand.checkVisibility()).toBe(isDrawerWidth);
    if (isDrawerWidth) {
      expect(heading.getBoundingClientRect().width).toBe(1);
      expect(description.getBoundingClientRect().top).toBe(
        heading.parentElement!.getBoundingClientRect().top
      );
    } else {
      expect(heading.getBoundingClientRect().height).toBeGreaterThan(1);
      expect(description.getBoundingClientRect().top).toBeGreaterThan(heading.getBoundingClientRect().bottom);
    }
    await screen.unmount();
  }
});

test('opening the home drawer preserves the lockup, logo and wordmark boxes exactly', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(async () => {
    document.documentElement.removeAttribute('data-sidebar-drawer');
    await page.viewport(previous.width, previous.height);
  });
  const screen = await render(
    <ShellContext value={SHUT_SHELL}>
      <ShellLayout
        sidebar={
          <div className={brandRow}>
            <SidebarColumnToggle />
            <SidebarBrand home="/" />
          </div>
        }
      >
        <Frame width={1440} title="Typerion" barTitle="brand" />
      </ShellLayout>
    </ShellContext>
  );
  for (const width of [360, 430, 768, SIDEBAR_BREAKPOINT_PX - 1]) {
    await page.viewport(width, PHONE.height);
    document.documentElement.removeAttribute('data-sidebar-drawer');
    const brand = findElement(screen.container, '[data-page-bar] [role="img"]');
    const before = [brand, findElement(brand, 'svg'), findElement(brand, 'span')].map(element =>
      element.getBoundingClientRect().toJSON()
    );
    document.documentElement.dataset.sidebarDrawer = '';
    const drawerBrand = findElement(screen.container, '#notebooks-sidebar [role="img"]');
    const after = [drawerBrand, findElement(drawerBrand, 'svg'), findElement(drawerBrand, 'span')].map(
      element => element.getBoundingClientRect().toJSON()
    );
    expect(after, `${width}px drawer handoff`).toEqual(before);
  }
});

test('actions fold by the bar width and keep their order, state and callbacks', async () => {
  const previousTheme = localStorage.getItem(THEME_STORAGE_KEY);
  onTestFinished(() => {
    if (previousTheme === null) {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, previousTheme);
    }
    window.dispatchEvent(new StorageEvent('storage', {key: THEME_STORAGE_KEY}));
  });
  chooseTheme('light');
  const onDownload = vi.fn(() => {
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('More actions');
  });
  const onRun = vi.fn();
  const onPublish = vi.fn();
  const actions: readonly PageAction[] = [
    {id: 'download', label: 'Download', glyph: downloadGlyph, onAction: onDownload},
    {id: 'run', label: 'Run all', glyph: playGlyph, shape: 'icon', isDisabled: true, onAction: onRun}
  ];
  const primary: PageAction = {id: 'publish', label: 'Publish', isPending: true, onAction: onPublish};
  const screen = await render(<Frame width={800} actions={actions} primary={primary} />);
  await expect.element(screen.getByRole('button', {name: 'Download', exact: true})).toBeVisible();
  await expect
    .element(screen.getByRole('button', {name: 'More actions', includeHidden: true}))
    .not.toBeVisible();

  await screen.rerender(<Frame width={420} actions={actions} primary={primary} />);
  await expect.element(screen.getByRole('button', {name: 'Download', includeHidden: true})).not.toBeVisible();
  const trigger = screen.getByRole('button', {name: 'More actions'});
  await trigger.click();
  const menu = screen.getByRole('menu');
  expect([...menu.element().querySelectorAll('[role="menuitem"]')].map(item => item.textContent)).toEqual([
    'Download',
    'Run all',
    'Publish',
    'Dark mode'
  ]);
  await expect
    .element(screen.getByRole('menuitem', {name: 'Run all'}))
    .toHaveAttribute('aria-disabled', 'true');
  await expect
    .element(screen.getByRole('menuitem', {name: 'Publish'}))
    .toHaveAttribute('aria-disabled', 'true');
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await screen.getByRole('menuitem', {name: 'Download', exact: true}).click();
  await vi.waitFor(() => expect(onDownload).toHaveBeenCalledOnce());
  expect(onRun).not.toHaveBeenCalled();
  expect(onPublish).not.toHaveBeenCalled();

  await trigger.click();
  await screen.getByRole('menuitem', {name: 'Dark mode'}).click();
  await expect.poll(() => document.documentElement.classList.contains('dark')).toBe(true);
});

test('a lone theme toggle stays in a narrow bar without a menu', async () => {
  const screen = await render(<Frame width={240} />);
  await expect.element(screen.getByRole('button', {name: /mode/})).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'More actions'})).not.toBeInTheDocument();
});

test("a host's app action sits just before the theme, which ends the bar, and the ⋮ holds it last", async () => {
  const onAction = vi.fn<(anchor: HTMLElement) => void>();
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const appAction: PageAction = {id: 'note', label: 'Note', glyph: messageGlyph, shape: 'icon', onAction};
  const withAppAction = {...host, slots: {...host.slots, appAction}};
  const screen = await render(<Frame width={800} host={withAppAction} />);
  const button = screen.getByRole('button', {name: 'Note', exact: true});
  await expect.element(button).toBeVisible();
  const controls = [...screen.container.querySelectorAll('[data-page-bar] button')].filter(
    control => control.getClientRects().length > 0
  );
  expect(controls.at(-1)?.textContent).toMatch(/mode/);
  expect(controls.at(-2)).toBe(button.element());
  await button.click();
  expect(onAction).toHaveBeenLastCalledWith(button.element());

  await screen.rerender(<Frame width={320} host={withAppAction} />);
  await expect.element(screen.getByRole('button', {name: 'Note', includeHidden: true})).not.toBeVisible();
  const trigger = screen.getByRole('button', {name: 'More actions'});
  await trigger.click();
  const items = [...screen.getByRole('menu').element().querySelectorAll('[role="menuitem"]')];
  expect(items.at(-1)?.textContent).toBe('Note');
  await screen.getByRole('menuitem', {name: 'Note'}).click();
  await vi.waitFor(() => expect(onAction).toHaveBeenLastCalledWith(trigger.element()));
});

test('five controls fold sooner than a shorter action bar', async () => {
  const actions: readonly PageAction[] = ['Download', 'Run all', 'Share', 'Publish'].map(label => ({
    id: label,
    label,
    onAction: vi.fn()
  }));
  const screen = await render(<Frame width={560} actions={actions.slice(0, 2)} />);
  await expect.element(screen.getByRole('button', {name: 'Download'})).toBeVisible();
  await screen.rerender(<Frame width={560} actions={actions} />);
  await expect.element(screen.getByRole('button', {name: 'More actions'})).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'Download', includeHidden: true})).not.toBeVisible();
});

test("an action's menu anchors to the control pressed, which stays active while the menu is open", async () => {
  const onAction = vi.fn<(anchor: HTMLElement) => void>();
  const share = (isOpen: boolean): readonly PageAction[] => [
    {id: 'share', label: 'Share', menu: {isOpen}, onAction}
  ];
  const screen = await render(<Frame width={800} actions={share(false)} />);
  const button = screen.getByRole('button', {name: 'Share'});
  await expect.element(button).toHaveAttribute('aria-haspopup', 'menu');
  await expect.element(button).toHaveAttribute('aria-expanded', 'false');
  const resting = getComputedStyle(button.element()).backgroundImage;

  await button.click();
  expect(onAction).toHaveBeenCalledExactlyOnceWith(button.element());
  await screen.rerender(<Frame width={800} actions={share(true)} />);
  await expect.element(button).toHaveAttribute('aria-expanded', 'true');
  await userEvent.unhover(button);
  await expect.poll(() => getComputedStyle(button.element()).backgroundImage).not.toBe(resting);
});

test('a folded copy confirms in place and clears when its menu reopens', async () => {
  const screen = await render(<CopiedFrame />);
  const trigger = screen.getByRole('button', {name: 'More actions'});
  const glyph = trigger.element().querySelector('svg')?.innerHTML;
  const box = trigger.element().getBoundingClientRect();
  await trigger.click();
  await screen.getByRole('menuitem', {name: 'Share'}).click();
  await expect.poll(() => trigger.element().querySelector('svg')?.innerHTML).not.toBe(glyph);
  expect(trigger.element().getBoundingClientRect()).toEqual(box);
  await trigger.click();
  await expect.element(screen.getByRole('menuitem', {name: 'Share'})).toBeVisible();
  expect(trigger.element().querySelector('svg')?.innerHTML).toBe(glyph);
});

test('a folded action opens a real dialog after the menu closes and returns focus to its trigger', async () => {
  const screen = await render(<DialogFrame />);
  const trigger = screen.getByRole('button', {name: 'More actions'});
  await trigger.click();
  await screen.getByRole('menuitem', {name: 'Publish'}).click();
  await expect.element(screen.getByRole('dialog', {name: 'Publish notebook'})).toBeVisible();
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await screen.getByRole('button', {name: 'Close dialog', exact: true}).click();
  await expect.element(trigger).toHaveFocus();
});

test('retiring a page cancels the menu operation waiting for focus restoration', async () => {
  const onAction = vi.fn();
  const actions: readonly PageAction[] = [{id: 'publish', label: 'Publish', onAction}];
  const screen = await render(<Frame width={420} actions={actions} title="First notebook" />);
  await screen.getByRole('button', {name: 'More actions'}).click();
  holdMenuAction(screen.getByRole('menuitem', {name: 'Publish'}).element());
  await screen.rerender(<p>Next notebook</p>);
  vi.runAllTimers();
  expect(onAction).not.toHaveBeenCalled();
});

test('a folded action survives a same-page callback replacement while focus returns', async () => {
  const original = vi.fn();
  const current = vi.fn();
  const screen = await render(
    <Frame width={420} actions={[{id: 'publish', label: 'Publish', onAction: original}]} />
  );
  await screen.getByRole('button', {name: 'More actions'}).click();
  holdMenuAction(screen.getByRole('menuitem', {name: 'Publish'}).element());
  await screen.rerender(
    <Frame width={420} actions={[{id: 'publish', label: 'Publish', onAction: current}]} />
  );
  vi.runAllTimers();
  expect(original).not.toHaveBeenCalled();
  expect(current).toHaveBeenCalledExactlyOnceWith(
    screen.getByRole('button', {name: 'More actions'}).element()
  );
});

test('a route change cancels a folded operation even when its callback stays the same', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const onAction = vi.fn();
  const actions: readonly PageAction[] = [{id: 'publish', label: 'Publish', onAction}];
  const screen = await render(
    <Frame host={host} width={420} actions={actions} heading={<h1>First page</h1>} />
  );
  await screen.getByRole('button', {name: 'More actions'}).click();
  holdMenuAction(screen.getByRole('menuitem', {name: 'Publish'}).element());
  host.navigate('/next');
  await screen.rerender(<Frame host={host} width={420} actions={actions} heading={<h1>Next page</h1>} />);
  await expect.element(screen.getByRole('heading', {name: 'Next page'})).toBeVisible();
  vi.runAllTimers();
  expect(onAction).not.toHaveBeenCalled();
});

test('at 320 px the mode switches from the ⋮ by keyboard, and the ⋮ says which mode is current', async () => {
  const screen = await render(<ModesFrame />);
  await expect.element(screen.getByRole('radiogroup', {name: 'Mode', includeHidden: true})).not.toBeVisible();
  readHTMLElement(screen.getByRole('button', {name: 'More actions'}).element()).focus();

  await userEvent.keyboard('{Enter}');
  await expect
    .element(screen.getByRole('menuitemradio', {name: 'Edit', exact: true}))
    .toHaveAttribute('aria-checked', 'true');
  await userEvent.keyboard('{ArrowDown}{Enter}');

  await expect.element(screen.getByText('In read mode')).toBeInTheDocument();
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await userEvent.keyboard('{Enter}');
  await expect
    .element(screen.getByRole('menuitemradio', {name: 'Preview', exact: true}))
    .toHaveAttribute('aria-checked', 'true');
});

test('a phone title uses the space released by its folded save status', async () => {
  for (const title of DRAFT_TITLES) {
    for (const width of [320, 360, 390, 430]) {
      const screen = await render(
        <DraftBarFrame title={title} saveState={{kind: 'saved'}} kind="host" shell="in-shell" width={width} />
      );
      const bar = findElement(screen.container, '[data-page-bar]');
      const button = screen.getByRole('button', {name: title}).element();
      const label = findElement(button, 'span');
      const gap = Number.parseFloat(getComputedStyle(bar).columnGap);
      expect(label.getBoundingClientRect().width).toBeGreaterThan(0);
      if (title === DRAFT_TITLES[0]) {
        expect(label.scrollWidth).toBe(label.clientWidth);
      } else {
        expect(readEndBox(bar).left - button.getBoundingClientRect().right).toBeLessThanOrEqual(gap * 2);
      }
      await screen.unmount();
    }
  }
});

test(
  "every bar keeps the title's start, its ⌄ and its status apart from 56 to 20 rem",
  async () => {
    const previousTheme = localStorage.getItem(THEME_STORAGE_KEY);
    onTestFinished(() => {
      if (previousTheme === null) {
        localStorage.removeItem(THEME_STORAGE_KEY);
      } else {
        localStorage.setItem(THEME_STORAGE_KEY, previousTheme);
      }
      window.dispatchEvent(new StorageEvent('storage', {key: THEME_STORAGE_KEY}));
    });
    await document.fonts.ready;
    for (const walk of BAR_WALKS) {
      chooseTheme(walk.theme);
      await walkDraftBar(walk);
    }
  },
  WIDTH_WALK_LIMIT_MS
);

/*
 * Helpers.
 */

/** @sideEffect Draws each title and stops on the first width whose controls collide. */
async function walkDraftBar({
  saveState,
  kind,
  shell,
  theme,
  name
}: (typeof BAR_WALKS)[number]): Promise<void> {
  for (const title of DRAFT_TITLES) {
    const bar = {title, saveState, kind, shell};
    const screen = await render(<DraftBarFrame {...bar} width={WIDEST_BAR_REM * REM_PX} />);
    for (const rem of BAR_WIDTHS_REM) {
      await screen.rerender(<DraftBarFrame {...bar} width={rem * REM_PX} />);
      expect(
        readBarProblems(screen.container, title, saveState),
        `${rem} rem, ${theme}, ${name}, ${kind}, ${shell}, "${title}"`
      ).toEqual([]);
    }
    await screen.unmount();
  }
}

/** @sideEffect Holds the native menu operation until the test releases its focus-restoration frames. */
function holdMenuAction(element: Element): void {
  vi.useFakeTimers({toFake: ['requestAnimationFrame', 'cancelAnimationFrame']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  element.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true}));
}

function Frame({
  width,
  host,
  title = 'Notebook',
  children = 'Notebook content',
  ...props
}: Partial<PageFrameProps> & {width: number; host?: EditorHost}) {
  return (
    <TestProvider host={host}>
      <div style={{width}}>
        <PageFrame {...props} title={title}>
          {children}
        </PageFrame>
      </div>
    </TestProvider>
  );
}

function CopiedFrame() {
  const copied = useCopyConfirmation();
  return (
    <Frame
      width={420}
      actions={[
        {
          id: 'share',
          label: 'Share',
          glyph: shareGlyph,
          copyConfirmation: copied,
          onAction: () => copied.show(LINK_COPIED, 'copied')
        }
      ]}
    />
  );
}

/**
 * A draft's bar as the editor builds it: its title menu, its save status, the mode switch and its end.
 * A host's bar has notebook-menu actions too, which wrap the title's button in their result's anchor.
 */
function DraftBarFrame({title, saveState, kind, shell, width}: DraftBar) {
  const [host] = useState(() => createBarHost(kind));
  const [editedAt] = useState(Date.now);
  const frame = (
    <Frame
      host={host}
      width={width}
      title={title}
      titleMenu={
        <DraftTitleMenu
          id={SAMPLE_ID}
          title={title}
          store={host.store}
          download={undefined}
          access={undefined}
        />
      }
      status={
        <SaveStatus saveState={saveState} notebookId={SAMPLE_ID} store={host.store} confirmedAt={editedAt} />
      }
      modes={EDITING}
      {...DRAFT_CONTROLS[kind]}
    />
  );
  if (shell === 'alone') {
    return frame;
  }
  return <ShellContext value={SHUT_SHELL}>{frame}</ShellContext>;
}

/** A phone's draft bar whose mode the ⋮ changes, with the mode it's in written under it. */
function ModesFrame() {
  const [mode, setMode] = useState<NotebookMode>('edit');
  return (
    <Frame
      width={PHONE.width}
      modes={{mode, onModeChange: setMode, isDisabled: false}}
      {...DRAFT_CONTROLS.core}
    >
      <p>{`In ${mode} mode`}</p>
    </Frame>
  );
}

function readHTMLElement(element: Element): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new Error('The element is not an HTML element.');
  }
  return element;
}

function createBarHost(kind: BarKind): EditorHost {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  if (kind === 'core') {
    return host;
  }
  return {...host, slots: {notebookMenuActions: () => []}};
}

/**
 * What's wrong with the bar as laid out now: a title clipped at its start or missing its ⌄, a title,
 * status and mode switch that run into one another, or a failure cut short rather than whole or folded.
 */
function readBarProblems(container: HTMLElement, title: string, saveState: SaveState): string[] {
  const bar = findElement(container, '[data-page-bar]');
  const button = findElement(container, `button[aria-label="${title}"]`);
  const boxes: BarBoxes = {
    shown: findElement(bar, ':scope > :first-child').getBoundingClientRect(),
    title: button.getBoundingClientRect(),
    end: readEndBox(bar)
  };
  const barBox = bar.getBoundingClientRect();
  const contentRight = barBox.right - Number.parseFloat(getComputedStyle(bar).paddingRight);
  return [
    ...listProblems([['the bar’s end runs past the bar', boxes.end.right > contentRight + LAYOUT_SLACK_PX]]),
    ...readTitleProblems(button, boxes),
    ...readStatusProblems(findElement(bar, '[data-save-state]'), saveState, boxes)
  ];
}

/** The title clipped at its start, missing its ⌄, or running into the bar's end. */
function readTitleProblems(button: Element, boxes: BarBoxes): string[] {
  const style = getComputedStyle(button);
  const contentLeft =
    boxes.title.left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft);
  const label = findElement(button, 'span');
  const text = label.getBoundingClientRect();
  const chevron = findElement(button, 'svg').getBoundingClientRect();
  return listProblems([
    [
      'the title shows less than its first letter and an ellipsis',
      text.width + LAYOUT_SLACK_PX < readLeastTitle(label)
    ],
    ['the title is cut by the bar’s start', boxes.title.right > boxes.shown.right + LAYOUT_SLACK_PX],
    [
      'the title’s first letter is clipped',
      text.left + LAYOUT_SLACK_PX < Math.max(contentLeft, boxes.shown.left)
    ],
    [
      'the title’s ⌄ is clipped',
      chevron.right > Math.min(boxes.title.right, boxes.shown.right) + LAYOUT_SLACK_PX
    ],
    ['the title runs into the bar’s end', boxes.title.right > boxes.end.left + LAYOUT_SLACK_PX]
  ]);
}

/** The status running into the title or the bar's end, or a failure that isn't whole or folded. */
function readStatusProblems(status: Element, saveState: SaveState, boxes: BarBoxes): string[] {
  const shownStatus = readShownStatusBox(status, saveState);
  if (shownStatus === undefined) {
    return listProblems([['the failure shows neither whole nor folded', saveState.kind === 'failed']]);
  }
  const isFailure = saveState.kind === 'failed';
  const isPastStart =
    shownStatus.left < boxes.shown.left - LAYOUT_SLACK_PX ||
    shownStatus.right > boxes.shown.right + LAYOUT_SLACK_PX;
  return listProblems([
    ['the title runs into the status', boxes.title.right > shownStatus.left + LAYOUT_SLACK_PX],
    ['the status runs into the bar’s end', shownStatus.right > boxes.end.left + LAYOUT_SLACK_PX],
    ['the failure is cut by the bar’s start', isFailure && isPastStart],
    ['the failure’s sentence ends in an ellipsis', isFailure && shownStatus.isCut]
  ]);
}

/** How wide the title's first letter and an ellipsis are, in the title's own font. */
function readLeastTitle(label: Element): number {
  const context = document.createElement('canvas').getContext('2d');
  if (context === null) {
    throw new Error('The page has no canvas to measure text with.');
  }
  context.font = getComputedStyle(label).font;
  return context.measureText(`${label.textContent?.charAt(0) ?? ''}…`).width;
}

function listProblems(checks: readonly (readonly [string, boolean])[]): string[] {
  return checks.filter(([, isWrong]) => isWrong).map(([problem]) => problem);
}

/**
 * The part of the status a reader sees: a failure's whole sentence or its folded "Not saved ⓘ", or a
 * settled status's words. `undefined` when none shows, as a narrow bar folds a settled status away.
 */
function readShownStatusBox(
  status: Element,
  saveState: SaveState
): {left: number; right: number; isCut: boolean} | undefined {
  if (saveState.kind !== 'failed') {
    if (!status.checkVisibility()) {
      return undefined;
    }
    const {left, right} = status.getBoundingClientRect();
    return {left, right, isCut: false};
  }
  const leaves = [...status.querySelectorAll('*')].filter(
    element => element.children.length === 0 && element.checkVisibility({visibilityProperty: true})
  );
  const whole = leaves.find(element => element.textContent?.startsWith('Couldn’t save.'));
  if (whole !== undefined) {
    const {left, right} = whole.getBoundingClientRect();
    return {left, right, isCut: whole.scrollWidth > whole.clientWidth};
  }
  const folded = leaves.find(element => element.textContent === FAILURE_SHORT);
  const tip = status.querySelector('button');
  if (folded === undefined || tip === null || !tip.checkVisibility()) {
    return undefined;
  }
  return {left: folded.getBoundingClientRect().left, right: tip.getBoundingClientRect().right, isCut: false};
}

/** Where what the bar shows past its start begins and ends: Edit and Preview and the end, or its ⋮. */
function readEndBox(bar: Element): {left: number; right: number} {
  const shown = [...bar.children].slice(1).filter(part => part.checkVisibility());
  const boxes = shown.map(part => part.getBoundingClientRect());
  if (boxes.length === 0) {
    throw new Error('The bar shows nothing past its start.');
  }
  return {
    left: Math.min(...boxes.map(box => box.left)),
    right: Math.max(...boxes.map(box => box.right))
  };
}

function findElement(parent: Element, selector: string): Element {
  const found = parent.querySelector(selector);
  if (found === null) {
    throw new Error(`The bar has no ${selector}.`);
  }
  return found;
}

function DialogFrame() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Frame width={420} primary={{id: 'publish', label: 'Publish', onAction: () => setIsOpen(true)}}>
      <Dialog title="Publish notebook" isOpen={isOpen} onOpenChange={setIsOpen}>
        Ready to publish.
      </Dialog>
    </Frame>
  );
}

function TestProvider({children, host: suppliedHost}: {children: ReactNode; host: EditorHost | undefined}) {
  const [host] = useState(
    () => suppliedHost ?? createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'})
  );
  const [queryClient] = useState(() => new QueryClient());
  return (
    <AppProvider host={host} queryClient={queryClient}>
      {children}
    </AppProvider>
  );
}

/** Where `selector` sits in the frame: from the frame's left edge, and below its bar. */
function readOffset(container: HTMLElement, selector: string): {left: number; top: number} {
  const target = container.querySelector(selector);
  const bar = container.querySelector('[data-page-bar]');
  if (target === null || bar === null) {
    throw new Error(`The frame drew no ${selector} or no bar.`);
  }
  const frame = bar.parentElement?.getBoundingClientRect();
  if (frame === undefined) {
    throw new Error('The bar sits in no frame.');
  }
  const box = target.getBoundingClientRect();
  return {
    left: Math.round(box.left - frame.left),
    top: Math.round(box.top - bar.getBoundingClientRect().bottom)
  };
}
