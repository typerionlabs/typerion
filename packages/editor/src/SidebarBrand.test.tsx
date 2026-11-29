import '#/index.css';
import {chooseTheme} from '@typerionlabs/ui';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ShellContext} from '#/shellContext.ts';
import {SidebarBrand} from '#/SidebarBrand.tsx';
import {brandRow} from '#/sidebarStyles.ts';
import {SidebarToggle} from '#/SidebarToggle.tsx';

/*
 * Tests.
 */

for (const theme of ['light', 'dark'] as const) {
  test(`the brand and sidebar toggle own their hover and focus in ${theme}`, async () => {
    chooseTheme(theme);
    onTestFinished(() =>
      chooseTheme(window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    );
    const toggleSidebar = vi.fn();
    const screen = await render(
      <ShellContext
        value={{
          isSidebarShown: true,
          isDrawerOpen: false,
          mode: 'column',
          toggleSidebar,
          closeDrawer: vi.fn()
        }}
      >
        <div className={brandRow}>
          <SidebarToggle placement="sidebar" />
          <SidebarBrand home="/" />
        </div>
      </ShellContext>
    );
    const toggle = screen.getByRole('button', {name: 'Hide sidebar'});
    const home = screen.getByRole('link', {name: 'Typerion', exact: true});
    const words = home.element().querySelector('[role="img"] > span')!;
    await userEvent.unhover(toggle);
    const resting = getComputedStyle(toggle.element()).color;
    await userEvent.hover(home);
    expect(getComputedStyle(toggle.element()).color).toBe(resting);
    expect(toggle.element().matches(':hover')).toBe(false);
    await expect.poll(() => getComputedStyle(words).textDecorationLine).toBe('underline');
    await userEvent.hover(toggle);
    await expect.poll(() => getComputedStyle(toggle.element()).color).not.toBe(resting);
    expect(home.element().hasAttribute('data-hovered')).toBe(false);
    expect(getComputedStyle(words).textDecorationLine).toBe('none');
    await userEvent.unhover(toggle);
    await userEvent.tab();
    await expect.element(toggle).toHaveFocus();
    expect(getComputedStyle(toggle.element()).outlineStyle).toBe('solid');
    await userEvent.tab();
    await expect.element(home).toHaveFocus();
    expect(getComputedStyle(home.element()).outlineStyle).toBe('solid');
    expect(getComputedStyle(toggle.element()).color).toBe(resting);
    expect(home.element().getAttribute('href')).toBe('/');
    expect(toggleSidebar).not.toHaveBeenCalled();
  });
}
