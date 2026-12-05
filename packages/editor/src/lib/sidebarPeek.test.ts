import {expect, onTestFinished, test, vi} from 'vitest';

import {connectSidebarPeek, SIDEBAR_PEEK_LEAVE_MS} from '#/lib/sidebarPeek.ts';
import {createAppStore} from '#/state/app.ts';
import {shellViewportChanged, sidebarToggled} from '#/state/chrome.ts';

/*
 * Tests.
 */

test('peek opens immediately, bridges trigger and panel, and cancels the leave timer on return', () => {
  const {store, trigger, panel, pageButton} = preparePeek();
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  dispatchPointer(trigger, 'pointerover');
  expect(store.getState().chrome.isSidebarPeeked).toBe(true);
  expect(trigger.hasAttribute('data-selected')).toBe(true);
  dispatchPointer(trigger, 'pointerout', panel);
  vi.advanceTimersByTime(SIDEBAR_PEEK_LEAVE_MS);
  expect(store.getState().chrome.isSidebarPeeked).toBe(true);
  dispatchPointer(panel, 'pointerout', pageButton);
  vi.advanceTimersByTime(SIDEBAR_PEEK_LEAVE_MS - 1);
  expect(store.getState().chrome.isSidebarPeeked).toBe(true);
  dispatchPointer(panel, 'pointerover', pageButton);
  vi.advanceTimersByTime(SIDEBAR_PEEK_LEAVE_MS);
  expect(store.getState().chrome.isSidebarPeeked).toBe(true);
  dispatchPointer(panel, 'pointerout', pageButton);
  vi.advanceTimersByTime(SIDEBAR_PEEK_LEAVE_MS);
  expect(store.getState().chrome.isSidebarPeeked).toBe(false);
  expect(trigger.hasAttribute('data-selected')).toBe(false);
});

test('peek exposes its landmark without adding tab stops, then restores controls when docked', () => {
  const {store, trigger, panel, link} = preparePeek();
  expect(panel.getAttribute('aria-hidden')).toBe('true');
  dispatchPointer(trigger, 'pointerover');
  expect(panel.hasAttribute('aria-hidden')).toBe(false);
  expect(panel.hasAttribute('inert')).toBe(false);
  expect(link.tabIndex).toBe(-1);
  store.dispatch(sidebarToggled());
  expect(panel.hasAttribute('aria-hidden')).toBe(false);
  expect(link.hasAttribute('tabindex')).toBe(false);
  expect(store.getState().chrome.isSidebarPeeked).toBe(false);
});

test('Escape and page focus dismiss the peek without moving focus or opening a drawer', () => {
  const {store, trigger, pageButton} = preparePeek();
  dispatchPointer(trigger, 'pointerover');
  document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
  expect(store.getState().chrome.isSidebarPeeked).toBe(false);
  dispatchPointer(trigger, 'pointerout', pageButton);
  dispatchPointer(pageButton, 'pointermove');
  dispatchPointer(trigger, 'pointerover');
  expect(store.getState().chrome.isSidebarPeeked).toBe(true);
  pageButton.focus();
  expect(store.getState().chrome.isSidebarPeeked).toBe(false);
  expect(document.activeElement).toBe(pageButton);
  expect(store.getState().chrome.isDrawerOpen).toBe(false);
});

test('an open sidebar menu keeps its peek anchored through focus and pointer exit', async () => {
  const {store, trigger, panel, pageButton} = preparePeek();
  const menuTrigger = document.createElement('button');
  menuTrigger.setAttribute('aria-haspopup', 'true');
  panel.append(menuTrigger);
  dispatchPointer(trigger, 'pointerover');
  menuTrigger.focus();
  menuTrigger.click();
  await Promise.resolve();
  expect(store.getState().chrome.isSidebarPeeked).toBe(true);
  menuTrigger.setAttribute('aria-expanded', 'true');
  pageButton.focus();
  dispatchPointer(panel, 'pointerout', pageButton);
  document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
  expect(store.getState().chrome.isSidebarPeeked).toBe(true);
  menuTrigger.setAttribute('aria-expanded', 'false');
  await vi.waitFor(() => expect(store.getState().chrome.isSidebarPeeked).toBe(false));
});

test('touch and a drawer-capable window never peek', () => {
  const {store, trigger} = preparePeek();
  trigger.dispatchEvent(new PointerEvent('pointerover', {bubbles: true, pointerType: 'touch'}));
  expect(store.getState().chrome.isSidebarPeeked).toBe(false);
  store.dispatch(shellViewportChanged('drawer'));
  dispatchPointer(trigger, 'pointerover');
  expect(store.getState().chrome.isSidebarPeeked).toBe(false);
});

/*
 * Helpers.
 */

/** @sideEffect Mounts a minimal shell and restores its listeners and timers after the test. */
function preparePeek() {
  const store = createAppStore();
  const container = document.createElement('div');
  container.innerHTML =
    '<header data-page-bar><button data-sidebar-toggle>Show sidebar</button></header><nav id="notebooks-sidebar"><a href="/other">Other notebook</a></nav><button data-page>Page action</button>';
  document.body.append(container);
  const trigger = container.querySelector<HTMLButtonElement>('[data-sidebar-toggle]')!;
  const panel = container.querySelector<HTMLElement>('nav')!;
  const link = container.querySelector<HTMLAnchorElement>('a')!;
  const pageButton = container.querySelector<HTMLButtonElement>('[data-page]')!;
  const release = connectSidebarPeek(store, document, 'direct');
  onTestFinished(() => {
    release();
    container.remove();
    vi.useRealTimers();
  });
  return {store, trigger, panel, link, pageButton};
}

/** @sideEffect Sends a pointer boundary event through the same document delegation as a real mouse. */
function dispatchPointer(target: Element, type: string, relatedTarget?: Element): void {
  target.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerType: 'mouse', relatedTarget}));
}
