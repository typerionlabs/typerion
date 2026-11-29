import '#/index.css';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {ShellContext} from '#/shellContext.ts';
import {SidebarBrand} from '#/SidebarBrand.tsx';
import {brandRow} from '#/sidebarStyles.ts';
import {SidebarToggle} from '#/SidebarToggle.tsx';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test('the toggle keeps a separate finger target beside the home link', async () => {
  const toggleSidebar = vi.fn();
  const screen = await render(
    <ShellContext
      value={{isSidebarShown: true, isDrawerOpen: false, mode: 'column', toggleSidebar, closeDrawer: vi.fn()}}
    >
      <div className={brandRow}>
        <SidebarToggle placement="sidebar" />
        <SidebarBrand home="/" />
      </div>
    </ShellContext>
  );
  const toggle = screen.getByRole('button', {name: 'Hide sidebar'});
  const home = screen.getByRole('link', {name: 'Typerion', exact: true});
  const buttonBox = toggle.element().getBoundingClientRect();
  const linkBox = home.element().getBoundingClientRect();
  expect(buttonBox.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(buttonBox.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(linkBox.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(buttonBox.right).toBeLessThanOrEqual(linkBox.left);
  const hit = document.elementFromPoint(linkBox.left + 1, linkBox.top + linkBox.height / 2);
  expect(hit?.closest('a')).toBe(home.element());
  await toggle.click();
  expect(toggleSidebar).toHaveBeenCalledOnce();
  expect(home.element().hasAttribute('data-hovered')).toBe(false);
  expect(window.matchMedia('(pointer: coarse)').matches).toBe(true);
  expect(page.getByRole('tooltip').query()).toBeNull();
});
