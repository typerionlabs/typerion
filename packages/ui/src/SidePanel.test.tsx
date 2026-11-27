import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {afterEach, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, server, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import {checkIsFlush, checkIsHalfIn, pushOffScreen} from '#/sheet.fixture.ts';
import {SidePanel, useIsSidePanelSheet} from '#/SidePanel.tsx';
import {css} from '#styled-system/css/index.js';
import {token} from '#styled-system/tokens/index.js';

/*
 * Constants.
 */

/** A wide window, where the page beside the panel still splits its cells. */
const WIDE = {width: 1400, height: 800};

/** A covering panel leaves the page's whole column underneath it. */
const MEDIUM = {width: 1000, height: 800};
const WIDE_WITH_SIDEBAR = {width: 1700, height: 800};

/** Half a pixel, the most a box's edge rounds by. */
const EDGE_SLOP_PX = 0.5;

const PHONE = {width: 390, height: 844};
const SHEET_EDGE_SLOP_PX = 1;

/** The browser's root font size, which the breakpoint tokens are in rems of. */
const ROOT_FONT_PX = 16;

/** Far enough down the page that a panel which scrolled with it would leave the window's top. */
const SCROLL_PX = 400;

/** A page tall enough to scroll. */
const PAGE_HEIGHT = 3000;

/*
 * Tests.
 */

afterEach(async () => {
  document.documentElement.removeAttribute('data-sidebar');
  await page.viewport(WIDE.width, WIDE.height);
});

for (const viewport of [WIDE, MEDIUM]) {
  test(`at ${viewport.width} px the panel focuses its heading, closes on Escape, and hands focus back`, async () => {
    await page.viewport(viewport.width, viewport.height);
    const screen = await render(<PanelDemo />);

    await userEvent.click(screen.getByRole('button', {name: 'Publish'}));
    await expect.element(screen.getByRole('heading', {name: 'Publish'})).toHaveFocus();
    expect(screen.getByRole('region', {name: 'Publish'}).element()).toBeTruthy();
    expect((await axe.run(screen.container)).violations).toEqual([]);

    await userEvent.keyboard('{Escape}');
    await expect.element(screen.getByRole('region', {name: 'Publish'})).not.toBeInTheDocument();
    await expect.element(screen.getByRole('button', {name: 'Publish'})).toHaveFocus();
  });
}

test('Escape in a menu inside the panel closes the menu first, then the panel', async () => {
  await page.viewport(WIDE.width, WIDE.height);
  const screen = await render(<PanelDemo />);
  await userEvent.click(screen.getByRole('button', {name: 'Publish'}));
  await userEvent.click(screen.getByRole('button', {name: 'More'}));
  await expect.element(screen.getByRole('menu')).toBeInTheDocument();

  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('region', {name: 'Publish'})).toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'More'})).toHaveFocus();

  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('region', {name: 'Publish'})).not.toBeInTheDocument();
});

for (const viewport of [WIDE, MEDIUM]) {
  test(`at ${viewport.width} px Tab carries on into the page without closing the panel`, async () => {
    await page.viewport(viewport.width, viewport.height);
    const screen = await render(<PanelDemo />);
    await userEvent.click(screen.getByRole('button', {name: 'Publish'}));
    await expect.element(screen.getByRole('heading', {name: 'Publish'})).toHaveFocus();
    await userEvent.tab();
    await expect.element(screen.getByRole('button', {name: 'Close panel'})).toHaveFocus();
    await userEvent.tab();
    await expect.element(screen.getByRole('button', {name: 'More'})).toHaveFocus();
    await userEvent.tab();

    await expect.element(screen.getByRole('button', {name: 'Later in the page'})).toHaveFocus();
    await expect.element(screen.getByRole('region', {name: 'Publish'})).toBeInTheDocument();
  });
}

for (const {name, viewport, sidebar} of [
  {name: 'a wide window', viewport: WIDE, sidebar: undefined},
  {name: 'a wide window beside the open sidebar', viewport: WIDE_WITH_SIDEBAR, sidebar: 'open'}
] as const) {
  test(`on ${name} the panel pushes the page over, so none of the page is under it`, async () => {
    if (sidebar !== undefined) {
      document.documentElement.dataset.sidebar = sidebar;
    }
    await page.viewport(viewport.width, viewport.height);
    const screen = await render(<PanelDemo />);
    await userEvent.click(screen.getByRole('button', {name: 'Publish'}));
    const panel = screen.getByRole('region', {name: 'Publish'}).element();
    const column = screen.getByRole('main').element();

    await expect
      .poll(() => column.getBoundingClientRect().right)
      .toBeLessThanOrEqual(panel.getBoundingClientRect().left + EDGE_SLOP_PX);
  });
}

for (const {name, viewport, sidebar} of [
  {name: 'a narrower window', viewport: MEDIUM, sidebar: 'closed'},
  {name: 'a wide window beside the open sidebar', viewport: WIDE, sidebar: 'open'}
] as const) {
  test(`on ${name} the panel covers the page without a scrim or modal focus`, async () => {
    document.documentElement.dataset.sidebar = sidebar;
    await page.viewport(viewport.width, viewport.height);
    const screen = await render(<PanelDemo />);
    const column = screen.getByRole('main').element();
    const before = column.getBoundingClientRect();
    await userEvent.click(screen.getByRole('button', {name: 'Publish'}));
    const panel = screen.getByRole('region', {name: 'Publish'}).element();
    expect(column.getBoundingClientRect().toJSON()).toEqual(before.toJSON());
    expect(panel.getBoundingClientRect().left).toBeLessThan(before.right);
    expect(panel.getBoundingClientRect().right).toBeCloseTo(window.innerWidth, 0);
    expect(getComputedStyle(panel).boxShadow).toBe('none');
    expect(getComputedStyle(panel).borderInlineStartStyle).toBe('solid');
    await userEvent.click(screen.getByRole('button', {name: 'After the panel'}));
    await expect.element(screen.getByRole('button', {name: 'After the panel'})).toHaveFocus();
    await expect.element(screen.getByRole('region', {name: 'Publish'})).not.toBeInTheDocument();
  });
}

test('covering and pushing preserve the focused control and its panel', async () => {
  await page.viewport(WIDE.width, WIDE.height);
  const screen = await render(<PanelDemo />);
  await userEvent.click(screen.getByRole('button', {name: 'Publish'}));
  const close = screen.getByRole('button', {name: 'Close panel'});
  await expect.element(screen.getByRole('heading', {name: 'Publish'})).toHaveFocus();
  await userEvent.tab();
  await page.viewport(MEDIUM.width, MEDIUM.height);
  await expect.element(close).toHaveFocus();
  await page.viewport(WIDE.width, WIDE.height);
  await expect.element(close).toHaveFocus();
});

test('the panel sits under the page bar and stays there as the page scrolls', async () => {
  await page.viewport(MEDIUM.width, MEDIUM.height);
  const screen = await render(<PanelDemo />);
  await userEvent.click(screen.getByRole('button', {name: 'Publish'}));
  const panel = screen.getByRole('region', {name: 'Publish'}).element();
  const barHeight = readPageBarHeight();
  expect(panel.getBoundingClientRect().top).toBeCloseTo(barHeight, 0);

  window.scrollTo(0, SCROLL_PX);
  await expect.poll(() => panel.getBoundingClientRect().top).toBeCloseTo(barHeight, 0);
  window.scrollTo(0, 0);
});

test('a panel closed from the page leaves focus where the reader put it', async () => {
  await page.viewport(WIDE.width, WIDE.height);
  const screen = await render(<PanelDemo />);
  await userEvent.click(screen.getByRole('button', {name: 'Publish'}));
  await expect.element(screen.getByRole('heading', {name: 'Publish'})).toHaveFocus();

  await userEvent.click(screen.getByRole('button', {name: 'After the panel'}));

  await expect.element(screen.getByRole('region', {name: 'Publish'})).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'After the panel'})).toHaveFocus();
});

test('a panel open as the window narrows into a sheet still hands focus back to its opener', async () => {
  await page.viewport(WIDE.width, WIDE.height);
  const screen = await render(<PanelDemo />);
  await userEvent.click(screen.getByRole('button', {name: 'Publish'}));
  await expect.element(screen.getByRole('heading', {name: 'Publish'})).toHaveFocus();

  await page.viewport(PHONE.width, PHONE.height);
  await expect.element(screen.getByRole('dialog', {name: 'Publish'})).toBeInTheDocument();
  await userEvent.keyboard('{Escape}');

  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'Publish'})).toHaveFocus();
});

test('on a phone the panel is a sheet over the window, named by its heading', async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const screen = await render(<PanelDemo />);

  await userEvent.click(screen.getByRole('button', {name: 'Publish'}));

  await expect.element(screen.getByRole('dialog', {name: 'Publish'})).toBeInTheDocument();
  expect(screen.getByRole('region', {name: 'Publish'}).query()).toBeNull();
  // A tap lands once the sheet has slid in flush with the window's edge.
  const sheet = screen.getByRole('dialog').element();
  await vi.waitFor(() =>
    expect(Math.abs(sheet.getBoundingClientRect().right - window.innerWidth)).toBeLessThan(1)
  );
  await userEvent.click(screen.getByRole('button', {name: 'Close panel'}));
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});

// Catching a sheet halfway through its slide depends on Chromium's frame timing.
test.skipIf(server.browser === 'webkit')(
  'a panel sheet knocked off screen mid-slide slides in, keeps focus, and still hands it back',
  async () => {
    await page.viewport(PHONE.width, PHONE.height);
    const screen = await render(<PanelDemo />);
    await userEvent.click(screen.getByRole('button', {name: 'Publish'}));
    const dialog = screen.getByRole('dialog', {name: 'Publish'});
    const sheetContent = dialog.element();
    await vi.waitFor(() => expect(checkIsHalfIn(sheetContent, 'end')).toBe(true), {interval: 2});

    pushOffScreen(sheetContent);

    await vi.waitFor(() => expect(checkIsFlush(sheetContent, 'end')).toBe(true));
    expect(sheetContent.contains(document.activeElement)).toBe(true);
    await userEvent.click(screen.getByRole('button', {name: 'Close panel'}));
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(screen.getByRole('button', {name: 'Publish'})).toHaveFocus();
  }
);

/*
 * Styles.
 */

const row = css({display: 'flex', alignItems: 'flex-start'});

const column = css({flex: '1', minWidth: 'none'});

test('the sheet hook reads a sheet just short of the sheet width, and a side panel at it', async () => {
  const sheetPx = Number.parseFloat(token('breakpoints.panelSheet')) * ROOT_FONT_PX;
  await page.viewport(sheetPx - 1, PHONE.height);
  const narrow = await render(<SheetProbe />);
  await expect.element(narrow.getByText('sheet')).toBeInTheDocument();
  await narrow.unmount();

  await page.viewport(sheetPx, PHONE.height);
  const wide = await render(<SheetProbe />);
  await expect.element(wide.getByText('beside')).toBeInTheDocument();
});

test('a side panel and the sheet hook agree on its form as the window narrows and widens', async () => {
  await page.viewport(MEDIUM.width, MEDIUM.height);
  const screen = await render(
    <>
      <SheetProbe />
      <SidePanel title="Publish" isOpen onClose={() => undefined}>
        <p>Ready.</p>
      </SidePanel>
    </>
  );
  await expect.element(screen.getByText('beside')).toBeInTheDocument();
  await expect.element(screen.getByRole('region', {name: 'Publish'})).toBeVisible();

  await page.viewport(PHONE.width, PHONE.height);
  await expect.element(screen.getByText('sheet')).toBeInTheDocument();
  await expect.element(screen.getByRole('dialog', {name: 'Publish'})).toBeVisible();

  await page.viewport(MEDIUM.width, MEDIUM.height);
  await expect.element(screen.getByText('beside')).toBeInTheDocument();
  await expect.element(screen.getByRole('region', {name: 'Publish'})).toBeVisible();
});

// This exit-timing case explicitly controls motion through Chromium's protocol.
test.skipIf(server.browser === 'webkit')(
  'the original opener returns after a narrowed sheet exits with its dialog root focused',
  async () => {
    await cdp().send('Emulation.setEmulatedMedia', {
      features: [{name: 'prefers-reduced-motion', value: 'no-preference'}]
    });
    onTestFinished(async () => {
      await cdp().send('Emulation.setEmulatedMedia', {features: []});
    });
    await page.viewport(WIDE.width, WIDE.height);
    const screen = await render(<PanelDemo />);
    const opener = screen.getByRole('button', {name: 'Publish'});
    await userEvent.click(opener);
    await expect.element(screen.getByRole('heading', {name: 'Publish'})).toHaveFocus();
    await document.fonts.ready;

    await page.viewport(PHONE.width, PHONE.height);
    const sheet = screen.getByRole('dialog', {name: 'Publish'});
    await expect.element(sheet).toBeInTheDocument();
    const dialogRoot = sheet.element() as HTMLElement;
    await vi.waitFor(() =>
      expect(Math.abs(dialogRoot.getBoundingClientRect().right - window.innerWidth)).toBeLessThan(
        SHEET_EDGE_SLOP_PX
      )
    );
    dialogRoot.focus({preventScroll: true});
    await expect.element(screen.getByRole('button', {name: 'Close panel'})).toHaveFocus();
    await userEvent.keyboard('{Escape}');

    await expect.element(sheet).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
  }
);

test('widening an open sheet keeps the panel’s original focus owner', async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const screen = await render(<PanelDemo />);
  const opener = screen.getByRole('button', {name: 'Publish'});
  await userEvent.click(opener);
  await expect.element(screen.getByRole('button', {name: 'Close panel'})).toHaveFocus();
  const openerNode = opener.element();
  const onOpenerFocus = vi.fn();
  openerNode.addEventListener('focus', onOpenerFocus);
  onTestFinished(() => {
    openerNode.removeEventListener('focus', onOpenerFocus);
  });

  await page.viewport(WIDE.width, WIDE.height);
  await expect.element(screen.getByRole('region', {name: 'Publish'})).toBeInTheDocument();
  await expect.element(screen.getByRole('heading', {name: 'Publish'})).toHaveFocus();
  expect(onOpenerFocus).not.toHaveBeenCalled();

  await userEvent.keyboard('{Escape}');
  await expect.element(opener).toHaveFocus();
});

test.each([WIDE, PHONE])('keyboard focus stays visible on open and close at $width px', async viewport => {
  await page.viewport(viewport.width, viewport.height);
  const screen = await render(<PanelDemo />);
  const opener = screen.getByRole('button', {name: 'Publish'});
  await userEvent.keyboard('{Tab}{Enter}');
  const initialFocus =
    viewport === PHONE
      ? screen.getByRole('button', {name: 'Close panel'})
      : screen.getByRole('heading', {name: 'Publish'});
  await expect.element(initialFocus).toHaveFocus();
  expect(getComputedStyle(initialFocus.element()).outlineStyle).toBe('solid');
  await userEvent.keyboard('{Escape}');
  await expect.element(opener).toHaveFocus();
  expect(getComputedStyle(opener.element()).outlineStyle).toBe('solid');
});

test.each([WIDE, MEDIUM])(
  'Tab and Enter during panel loading reach its persistent Close control at $width px',
  async viewport => {
    await page.viewport(viewport.width, viewport.height);
    const screen = await render(<LoadingPanelDemo phase="loading" />);
    const opener = screen.getByRole('button', {name: 'Publish', exact: true});
    await userEvent.keyboard('{Tab}{Enter}{Tab}');
    const close = screen.getByRole('button', {name: 'Close panel'});
    await expect.element(close).toHaveFocus();
    expect(getComputedStyle(close.element()).outlineStyle).toBe('solid');

    await screen.rerender(<LoadingPanelDemo phase="ready" />);
    await expect.element(close).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect.element(screen.getByRole('region', {name: 'Publish'})).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
    expect(getComputedStyle(opener.element()).outlineStyle).toBe('solid');
  }
);

/*
 * Helpers.
 */

function PanelDemo() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <div className={row}>
        <main className={column} style={{height: PAGE_HEIGHT}}>
          <Button onPress={() => setIsOpen(true)}>Publish</Button>
          <Button onPress={() => setIsOpen(false)}>After the panel</Button>
        </main>
        <SidePanel title="Publish" isOpen={isOpen} onClose={() => setIsOpen(false)}>
          <p>Anyone with the link can read it for 7 days.</p>
          <MenuTrigger>
            <Button>More</Button>
            <Menu>
              <MenuItem id="copy">Copy link</MenuItem>
            </Menu>
          </MenuTrigger>
        </SidePanel>
      </div>
      <Button>Later in the page</Button>
    </>
  );
}

function LoadingPanelDemo({phase}: {phase: 'loading' | 'ready'}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Publish</Button>
      <SidePanel title="Publish" isOpen={isOpen} onClose={() => setIsOpen(false)}>
        {phase === 'loading' ? (
          <p>Loading…</p>
        ) : (
          <>
            <p>Run every cell first.</p>
            <Button isDisabled>Publish notebook</Button>
            <Button>Run all</Button>
          </>
        )}
      </SidePanel>
    </>
  );
}

/** The page bar's height as the design system sets it, in pixels. */
function readPageBarHeight(): number {
  const probe = document.createElement('div');
  probe.style.height = token.var('sizes.pageBar');
  document.body.append(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height;
}

/** Says which form a side panel takes at this width, as the sheet hook reads it. */
function SheetProbe() {
  return <p>{useIsSidePanelSheet() ? 'sheet' : 'beside'}</p>;
}
