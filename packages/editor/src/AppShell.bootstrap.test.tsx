import '#/index.css';
import {EARLY_INPUT_SCRIPT} from '@typerionlabs/ui';
import {expect, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {renderEarlyShell} from '#/shellHydration.fixture.tsx';
import {SIDEBAR_CHROME} from '#/shellScript.ts';

/*
 * Constants.
 */

const DESKTOP = {width: 1280, height: 900};
const SIDEBAR_KEYS = [
  {name: 'a non-ASCII Latin key', key: 'ç', composition: 'idle', isMatch: false},
  {name: 'an IME-composing key', key: 'b', composition: 'composing', isMatch: false},
  {name: 'a non-Latin physical B key', key: 'в', composition: 'idle', isMatch: true}
] as const;

/*
 * Tests.
 */

test('desktop bootstrap persists real button and Mod+B changes before hydration adopts the open column', async () => {
  const shell = await renderEarlyShell({viewport: DESKTOP, storedChoice: 'closed'});
  const sidebar = page.getByRole('navigation', {name: 'Your notebooks', includeHidden: true});
  await page.getByRole('button', {name: 'Show sidebar', exact: true}).click();
  await expect.element(sidebar).toBeVisible();
  await expect
    .element(sidebar.getByRole('button', {name: 'Hide sidebar', exact: true}))
    .toHaveAttribute('aria-expanded', 'true');
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('open');
  await userEvent.keyboard('{ControlOrMeta>}b{/ControlOrMeta}');
  await expect.element(sidebar).not.toBeVisible();
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('closed');
  await userEvent.keyboard('{ControlOrMeta>}b{/ControlOrMeta}');
  await expect.element(sidebar).toBeVisible();
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('open');

  await shell.hydrate();
  await expect.element(sidebar).toBeVisible();
  await sidebar.getByRole('button', {name: 'Hide sidebar', exact: true}).click();
  await expect.element(sidebar).not.toBeVisible();
  await expect
    .element(page.getByRole('button', {name: 'Show sidebar', exact: true}))
    .toHaveAttribute('aria-expanded', 'false');
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('closed');
});

test('a column opened after closed-start hydration names its visible close action', async () => {
  const shell = await renderEarlyShell({viewport: DESKTOP, storedChoice: 'closed'});
  await shell.hydrate();
  await page.getByRole('button', {name: 'Show sidebar', exact: true}).click();
  const sidebar = page.getByRole('navigation', {name: 'Your notebooks'});
  await expect
    .element(sidebar.getByRole('button', {name: 'Hide sidebar', exact: true}))
    .toHaveAttribute('aria-expanded', 'true');
});

test('a saved desktop column is visible before hydration and remains the connected choice', async () => {
  const shell = await renderEarlyShell({viewport: DESKTOP, storedChoice: 'open'});
  const sidebar = page.getByRole('navigation', {name: 'Your notebooks', includeHidden: true});
  await expect.element(sidebar).toBeVisible();
  expect(document.documentElement.dataset.sidebar).toBe('open');

  await shell.hydrate();
  await expect.element(sidebar).toBeVisible();
  await userEvent.keyboard('{ControlOrMeta>}b{/ControlOrMeta}');
  await expect.element(sidebar).not.toBeVisible();
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('closed');
});

test('the server-painted corner keeps its geometry and replays an early press into its menu', async () => {
  const script = document.createElement('script');
  script.textContent = EARLY_INPUT_SCRIPT;
  document.head.append(script);
  script.remove();
  const shell = await renderEarlyShell({viewport: DESKTOP, storedChoice: 'open'});
  const trigger = page.getByRole('button', {name: 'Settings', exact: true});
  const before = trigger.element().getBoundingClientRect().toJSON();
  await trigger.click();
  await shell.hydrate();
  await expect.element(page.getByRole('menuitem', {name: 'Keyboard shortcuts'})).toBeVisible();
  expect(trigger.element().getBoundingClientRect().toJSON()).toEqual(before);
  await expect.element(trigger).toHaveAttribute('aria-expanded', 'true');
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
});

test.each(SIDEBAR_KEYS)(
  '$name matches the live shortcut policy before hydration',
  async ({key, composition, isMatch}) => {
    const shell = await renderEarlyShell({viewport: DESKTOP, storedChoice: 'closed'});
    const earlyPrevented = dispatchSidebarKey(key, 'KeyB', composition);
    const earlyChoice = document.documentElement.dataset.sidebar;
    await shell.hydrate();
    const connectedChoice = document.documentElement.dataset.sidebar;
    const connectedPrevented = dispatchSidebarKey(key, 'KeyB', composition);
    const oppositeChoice = connectedChoice === 'open' ? 'closed' : 'open';
    const afterEvent = isMatch ? oppositeChoice : connectedChoice;
    await userEvent.keyboard('{ControlOrMeta>}b{/ControlOrMeta}');
    expect(document.documentElement.dataset.sidebar).toBe(afterEvent === 'open' ? 'closed' : 'open');
    expect(connectedPrevented).toBe(isMatch);
    expect({earlyChoice, earlyPrevented}).toEqual({
      earlyChoice: isMatch ? 'open' : 'closed',
      earlyPrevented: isMatch
    });
  }
);

test('phone bootstrap and native drawer close return focus without changing the saved desktop choice', async () => {
  const shell = await renderEarlyShell({storedChoice: 'open'});
  const sidebar = page.getByRole('navigation', {name: 'Your notebooks', includeHidden: true});
  const trigger = page.getByRole('button', {name: 'Show sidebar', exact: true});
  const toggle = trigger.element();
  await expect.element(sidebar).not.toBeVisible();
  await trigger.click();
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBe('early');
  await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('true');
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('open');
  await userEvent.keyboard('{Escape}');
  await expect.poll(() => document.documentElement.dataset.sidebarDrawer).toBeUndefined();
  await expect.element(trigger).toHaveFocus();
  await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('false');
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('open');

  await shell.hydrate();
  await trigger.click();
  const drawer = page.getByRole('dialog', {name: 'Your notebooks'});
  await expect.element(drawer).toBeVisible();
  await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('true');
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('open');
  await drawer.getByRole('button', {name: 'Hide sidebar', exact: true}).click();
  await expect.element(drawer).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('false');
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('open');

  await page.viewport(DESKTOP.width, DESKTOP.height);
  await expect.element(sidebar).toBeVisible();
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('open');
});

test.each([232, 288, 420])('a remembered %i px column paints at its hydrated width', async width => {
  const shell = await renderEarlyShell({viewport: DESKTOP, storedChoice: `open:${width}`});
  const sidebar = document.getElementById(SIDEBAR_CHROME.sidebarId)!;
  const main = shell.container.querySelector('main')!;
  const first = main.getBoundingClientRect().toJSON();
  expect(sidebar.getBoundingClientRect().width).toBe(width);
  await shell.hydrate();
  expect(main.getBoundingClientRect().toJSON()).toEqual(first);
  expect(sidebar.getBoundingClientRect().width).toBe(width);
  await page.getByRole('button', {name: 'Hide sidebar', exact: true}).click();
  await page.getByRole('button', {name: 'Show sidebar', exact: true}).click();
  expect(sidebar.getBoundingClientRect().width).toBe(width);
});

/*
 * Helpers.
 */

/** @sideEffect Dispatches an actual native key event through the document's current shortcut owner. */
function dispatchSidebarKey(key: string, code: string, composition: 'idle' | 'composing'): boolean {
  const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform);
  const event = new KeyboardEvent('keydown', {
    key,
    code,
    ctrlKey: !isMac,
    metaKey: isMac,
    bubbles: true,
    cancelable: true,
    isComposing: composition === 'composing'
  });
  document.body.dispatchEvent(event);
  return event.defaultPrevented;
}
