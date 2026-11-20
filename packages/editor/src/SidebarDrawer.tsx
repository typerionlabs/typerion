import {settleSheet, Sheet} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useLayoutEffect} from 'react';

import {SIDEBAR_CHROME} from '#/shellScript.ts';
import {SidebarContents} from '#/SidebarContents.tsx';
import type {SidebarNotebookGroup} from '#/types/sidebar.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const DRAWER_LABEL = 'Your notebooks';
const DRAWER_SELECTOR = `[role="dialog"][aria-label="${DRAWER_LABEL}"]`;
const PAGE_TRIGGER_SELECTOR = '[data-page-bar] [data-sidebar-toggle]';
const CONTROL_SELECTOR = 'button, a[href]';
const DRAWER_SIDE = 'start';

/*
 * Components.
 */

/** Loaded only after a narrow window needs the native swipeable drawer. */
export function SidebarDrawer({
  isOpen,
  onOpenChange,
  onEntered,
  currentId,
  groups
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Hears once this drawer has taken over from the early drawer, or slid in without one. */
  onEntered: () => void;
  currentId: string | undefined;
  groups: readonly SidebarNotebookGroup[];
}) {
  const takeOver = useEffectEvent(onEntered);
  // A layout effect, so the drawer is out of reach before its first paint.
  useLayoutEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    return holdUnderEarlyDrawer(takeOver);
  }, [isOpen]);
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    // The bootstrap close button is hidden after handoff, so the page toggle owns return focus.
    const trigger = document.querySelector<HTMLElement>(PAGE_TRIGGER_SELECTOR);
    return () => {
      const active = document.activeElement;
      const hasDrawerFocus =
        active === document.body || (active !== null && active.closest(DRAWER_SELECTOR) !== null);
      if (trigger?.isConnected === true && hasDrawerFocus) {
        trigger.focus({preventScroll: true});
      }
    };
  }, [isOpen]);
  return (
    <Sheet
      side={DRAWER_SIDE}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      onEntered={onEntered}
      label={{text: DRAWER_LABEL}}
    >
      <nav className={contents} aria-label={DRAWER_LABEL}>
        <SidebarContents placement="drawer" currentId={currentId} groups={groups} />
      </nav>
    </Sheet>
  );
}

/*
 * Styles.
 */

const contents = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'sidebar.gap',
  minHeight: 'none',
  height: 'fill'
});

/*
 * Helpers.
 */

/**
 * While the early drawer still stands where this drawer slides in, keeps this one out of reach beneath
 * it, so a reader and a screen reader find one drawer. React Aria shuts the page behind an opening sheet
 * at a moment of its own, sometimes before the slide ends, and the early drawer is shut with it. Then
 * this drawer takes over in the same task, at rest where the early one stood, with focus in it, so nothing
 * moves and no tap or focus is lost.
 * @sideEffect Marks the drawer inert and watches the document until it takes over or the early drawer
 * goes. Returns the stop.
 */
function holdUnderEarlyDrawer(onTakeOver: () => void): () => void {
  const root = document.documentElement;
  const drawer = document.querySelector<HTMLElement>(DRAWER_SELECTOR);
  const track = document.getElementById(SIDEBAR_CHROME.sidebarId)?.parentElement ?? undefined;
  if (root.dataset.sidebarDrawer !== SIDEBAR_CHROME.earlyDrawer || drawer === null || track === undefined) {
    return () => {};
  }
  drawer.inert = true;
  const release = (): void => {
    observer.disconnect();
    drawer.inert = false;
  };
  const takeOver = (): void => {
    const focused = document.activeElement;
    release();
    settleSheet(drawer, DRAWER_SIDE);
    const match = findVisiblyFocusedMatch(drawer, track, focused);
    onTakeOver();
    (match ?? drawer).focus({preventScroll: true});
  };
  const check = (): void => {
    if (root.dataset.sidebarDrawer !== SIDEBAR_CHROME.earlyDrawer) {
      release();
    } else if (track.closest('[inert]') !== null) {
      takeOver();
    }
  };
  const observer = new MutationObserver(check);
  observer.observe(root, {
    subtree: true,
    attributes: true,
    attributeFilter: ['inert', 'data-sidebar-drawer']
  });
  check();
  return release;
}

/**
 * The control in `drawer` named as `control` is, when a keyboard put focus on `control` in the early
 * drawer's `track`. Focus a tap left there shows no ring, and its match would show one, so it has none.
 */
function findVisiblyFocusedMatch(
  drawer: HTMLElement,
  track: HTMLElement,
  control: Element | null
): HTMLElement | undefined {
  if (control === null || !track.contains(control) || !control.matches(':focus-visible')) {
    return undefined;
  }
  const name = readControlName(control);
  return [...drawer.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)].find(
    candidate => candidate.tagName === control.tagName && readControlName(candidate) === name
  );
}

function readControlName(control: Element): string {
  return control.getAttribute('aria-label') ?? control.textContent.trim();
}
