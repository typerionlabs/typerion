import type {Store} from '@reduxjs/toolkit';
import {readMediaQuery} from '@typerionlabs/ui';

import {SIDEBAR_CHROME} from '#/shellScript.ts';
import type {AppState} from '#/state/app.ts';
import {sidebarPeekOpened, sidebarPeekClosed} from '#/state/chrome.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

export const SIDEBAR_PEEK_LEAVE_MS = 180;
const HOVER_QUERY = '(hover: hover) and (pointer: fine)';
const TRIGGER_SELECTOR = '[data-page-bar] [data-sidebar-toggle]';
const FOCUSABLE_SELECTOR = 'a[href], button, input, select, textarea, [tabindex]';

/*
 * Styles.
 */

const peek = css({
  // Docking cancels an in-flight peek rather than carrying its slide into the column.
  ':root[data-sidebar-ready][data-sidebar="open"] &': {
    sidebar: {transition: 'none'}
  },
  ':root[data-sidebar-ready][data-sidebar="closed"] &': {
    sidebar: {
      display: 'flex',
      position: 'fixed',
      insetInlineStart: 'none',
      top: '{sizes.pageBar}',
      height: 'calc(100dvh - token(sizes.pageBar))',
      zIndex: 'panel',
      boxShadow: 'popover',
      visibility: 'hidden',
      opacity: 'hidden',
      transform: 'translateX(calc(-1 * token(spacing.peekSlide)))',
      pointerEvents: 'none'
    }
  },
  ':root[data-sidebar-ready][data-sidebar-peek-motion][data-sidebar="closed"] &': {
    sidebar: {
      transitionProperty: 'opacity, transform, visibility',
      transitionDuration: 'token(durations.peekFade), token(durations.slide), token(durations.immediate)',
      transitionTimingFunction: 'out',
      transitionDelay: 'token(durations.immediate), token(durations.immediate), token(durations.slide)',
      _motionReduce: {transition: 'none'}
    }
  },
  ':root[data-sidebar-ready][data-sidebar-peek-motion][data-sidebar-peek][data-sidebar="closed"] &': {
    sidebar: {
      visibility: 'visible',
      opacity: 'visible',
      transform: 'none',
      pointerEvents: 'auto',
      transitionDelay: 'immediate'
    }
  }
});
const peekClasses = peek.split(' ');

/*
 * Helpers.
 */

/** @sideEffect Connects pointer-only peeking without giving the overlay keyboard or modal ownership. */
export function connectSidebarPeek(
  store: Store<AppState>,
  document: Document,
  preparation: 'direct' | 'deferred'
): () => void {
  const root = document.documentElement;
  const panel = document.getElementById(SIDEBAR_CHROME.sidebarId);
  panel?.classList.add(...peekClasses);
  const hover = readMediaQuery(HOVER_QUERY);
  const pending: {timer?: ReturnType<typeof setTimeout>} = {};
  const tabStops = new Map<HTMLElement, string | undefined>();
  const boundary = {sidebar: store.getState().chrome.sidebar, shouldWaitForExit: false};
  const checkHasOpenMenu = (): boolean =>
    panel !== null && panel.querySelector('[aria-haspopup][aria-expanded="true"]') !== null;
  const clearClose = (): void => {
    clearTimeout(pending.timer);
    delete pending.timer;
  };
  const close = (): void => {
    if (checkHasOpenMenu()) {
      return;
    }
    clearClose();
    store.dispatch(sidebarPeekClosed());
  };
  const checkIsPointerArea = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    (target.closest(TRIGGER_SELECTOR) !== null || panel?.contains(target) === true);
  const open = (): void => {
    clearClose();
    if (boundary.shouldWaitForExit) {
      return;
    }
    if (hover?.matches) {
      store.dispatch(sidebarPeekOpened());
    }
  };
  const over = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch' && checkIsPointerArea(event.target)) {
      open();
    }
  };
  const out = (event: PointerEvent): void => {
    if (checkIsPointerArea(event.target) && !checkIsPointerArea(event.relatedTarget)) {
      clearClose();
      pending.timer = setTimeout(close, SIDEBAR_PEEK_LEAVE_MS);
    }
  };
  const move = (event: PointerEvent): void => {
    if (!checkIsPointerArea(event.target)) {
      boundary.shouldWaitForExit = false;
    }
  };
  const dismiss = (): void => {
    if (checkHasOpenMenu()) {
      return;
    }
    if (store.getState().chrome.isSidebarPeeked) {
      boundary.shouldWaitForExit = true;
    }
    close();
  };
  const focus = (event: FocusEvent): void => {
    if (
      event.target instanceof Element &&
      panel?.contains(event.target) &&
      event.target.closest('[aria-haspopup]')
    ) {
      return;
    }
    dismiss();
  };
  const key = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      dismiss();
    }
  };
  const press = (event: MouseEvent): void => {
    if (
      store.getState().chrome.isSidebarPeeked &&
      event.target instanceof Node &&
      panel?.contains(event.target)
    ) {
      // Keep pointer actions working without moving focus into an assistive-technology-hidden panel.
      event.preventDefault();
    }
  };
  const activate = (event: MouseEvent): void => {
    if (
      event.target instanceof Element &&
      panel?.contains(event.target) &&
      event.target.closest('a, button') &&
      !event.target.closest('[aria-haspopup]')
    ) {
      queueMicrotask(close);
    }
  };
  const render = (): void => {
    const {sidebar, mode, isSidebarPeeked} = store.getState().chrome;
    const isPointerOnly = mode === 'column' && sidebar === 'closed';
    if (sidebar !== boundary.sidebar) {
      boundary.shouldWaitForExit =
        sidebar === 'closed' && document.querySelector('[data-sidebar-toggle]:hover') !== null;
      boundary.sidebar = sidebar;
    }
    root.toggleAttribute('data-sidebar-ready', true);
    root.toggleAttribute('data-sidebar-peek', isSidebarPeeked);
    if (isSidebarPeeked) {
      root.setAttribute('data-sidebar-peek-motion', '');
    } else if (!isPointerOnly) {
      root.removeAttribute('data-sidebar-peek-motion');
    }
    setPanelAccess(panel, tabStops, isPointerOnly ? 'pointer-only' : 'docked');
    for (const trigger of document.querySelectorAll(TRIGGER_SELECTOR)) {
      trigger.toggleAttribute('data-selected', isSidebarPeeked);
    }
  };
  render();
  const previous = {chrome: store.getState().chrome};
  const unsubscribe = store.subscribe(() => {
    const next = store.getState().chrome;
    const before = previous.chrome;
    previous.chrome = next;
    if (
      next.sidebar !== before.sidebar ||
      next.mode !== before.mode ||
      next.isSidebarPeeked !== before.isSidebarPeeked
    ) {
      render();
    }
  });
  const observer = new MutationObserver(records => {
    render();
    if (
      records.some(record => record.type === 'attributes') &&
      !checkHasOpenMenu() &&
      !panel?.matches(':hover')
    ) {
      dismiss();
    }
  });
  if (panel !== null) {
    observer.observe(panel, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-expanded']
    });
  }
  document.addEventListener('pointerover', over);
  document.addEventListener('pointerout', out);
  document.addEventListener('pointermove', move);
  document.addEventListener('focusin', focus);
  document.addEventListener('keydown', key);
  document.addEventListener('mousedown', press, true);
  document.addEventListener('click', activate);
  hover?.addEventListener('change', close);
  // Deferred preparation can finish after entry, while ordinary hydration has no new pointer intent.
  if (preparation === 'deferred' && document.querySelector(TRIGGER_SELECTOR)?.matches(':hover')) {
    open();
  }
  return () => {
    clearClose();
    unsubscribe();
    observer.disconnect();
    document.removeEventListener('pointerover', over);
    document.removeEventListener('pointerout', out);
    document.removeEventListener('pointermove', move);
    document.removeEventListener('focusin', focus);
    document.removeEventListener('keydown', key);
    document.removeEventListener('mousedown', press, true);
    document.removeEventListener('click', activate);
    hover?.removeEventListener('change', close);
    root.removeAttribute('data-sidebar-ready');
    root.removeAttribute('data-sidebar-peek');
    root.removeAttribute('data-sidebar-peek-motion');
    setPanelAccess(panel, tabStops, 'docked');
    panel?.classList.remove(...peekClasses);
    for (const trigger of document.querySelectorAll(TRIGGER_SELECTOR)) {
      trigger.removeAttribute('data-selected');
    }
  };
}

/** @sideEffect Makes a peek pointer-only and restores each control's original tab order on docking. */
function setPanelAccess(
  panel: HTMLElement | null,
  tabStops: Map<HTMLElement, string | undefined>,
  access: 'pointer-only' | 'docked'
): void {
  if (access === 'pointer-only') {
    panel?.setAttribute('aria-hidden', 'true');
    for (const element of panel?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []) {
      if (!tabStops.has(element)) {
        tabStops.set(element, element.getAttribute('tabindex') ?? undefined);
        element.tabIndex = -1;
      }
    }
    return;
  }
  panel?.removeAttribute('aria-hidden');
  for (const [element, previous] of tabStops) {
    if (previous === undefined) {
      element.removeAttribute('tabindex');
    } else {
      element.setAttribute('tabindex', previous);
    }
  }
  tabStops.clear();
}
