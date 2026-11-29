import {Sheet} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useLayoutEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';

import {SIDEBAR_CHROME} from '#/shellScript.ts';
import {SidebarContents} from '#/SidebarContents.tsx';
import {SidebarDrawerCloseButton} from '#/SidebarDrawerCloseButton.tsx';
import type {SidebarNotebookGroup} from '#/types/sidebar.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type EarlyFocus = {
  readonly key: string;
  readonly isVisible: boolean;
};

/*
 * Constants.
 */

const DRAWER_LABEL = 'Your notebooks';
const DRAWER_SELECTOR = `[role="dialog"][aria-label="${DRAWER_LABEL}"]`;
const PAGE_TRIGGER_SELECTOR = '[data-page-bar] [data-sidebar-toggle]';
const CONTROL_SELECTOR = 'button, a[href]';

/*
 * Components.
 */

/** Loaded only after a narrow window needs the native swipeable drawer. */
export function SidebarDrawer({
  isOpen,
  onOpenChange,
  onTakeOver,
  currentId,
  groups
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Hears once, when this drawer takes over from the early drawer the page showed before its code. */
  onTakeOver: () => void;
  currentId: string | undefined;
  groups: readonly SidebarNotebookGroup[];
}) {
  const [isCovered, setIsCovered] = useState(checkIsEarlyDrawerShown);
  const [wasOpen, setWasOpen] = useState(isOpen);
  // A drawer closed while covered, as when the reader shuts the early drawer mid-handoff, opens again
  // covered only if an early drawer stands then, so a later opening slides in.
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setIsCovered(checkIsEarlyDrawerShown());
    }
  }
  const handOverRef = useRef<(() => void) | undefined>(undefined);
  const takeOver = useEffectEvent(onTakeOver);
  // A layout effect, so it watches before React Aria's own effects can shut the page.
  useLayoutEffect(() => {
    if (!isOpen || !isCovered) {
      return undefined;
    }
    const watch = watchEarlyDrawer(() => flushSync(() => setIsCovered(false)), takeOver);
    handOverRef.current = watch.handOver;
    return () => {
      handOverRef.current = undefined;
      watch.stop();
    };
  }, [isOpen, isCovered]);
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
      side="start"
      layout="edge"
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isCovered={isCovered}
      onEntered={() => handOverRef.current?.()}
      label={{text: DRAWER_LABEL}}
    >
      <nav className={contents} aria-label={DRAWER_LABEL}>
        <SidebarContents control={<SidebarDrawerCloseButton />} currentId={currentId} groups={groups} />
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
  padding: 'sidebar',
  minHeight: 'none',
  height: 'fill'
});

/*
 * Helpers.
 */

function checkIsEarlyDrawerShown(): boolean {
  return document.documentElement.dataset.sidebarDrawer === SIDEBAR_CHROME.earlyDrawer;
}

/**
 * Watches the early drawer that covers this one for the moment to hand over. React Aria marks the page
 * behind an open modal inert, the early drawer with it, at a moment of its own that has no public
 * signal: sometimes at once, sometimes once the slide ends. That mark is the trigger, since from then on
 * the early drawer takes no tap or focus. The sheet's slide ending is the fallback, should React Aria
 * ever mark something else. Handing over uncovers the sheet at rest, retires the early drawer and moves
 * keyboard focus to the matching control, all in one task. An early drawer that goes another way, as by
 * a route change, only uncovers the sheet.
 * @sideEffect Observes the document and the early drawer's focus until the returned stop.
 */
function watchEarlyDrawer(
  uncover: () => void,
  onTakeOver: () => void
): {readonly handOver: () => void; readonly stop: () => void} {
  const root = document.documentElement;
  const track = document.getElementById(SIDEBAR_CHROME.sidebarId)?.parentElement ?? undefined;
  // What had focus is read as it moves, since an engine may drop focus once the drawer turns inert.
  const watch = {last: readEarlyFocus(track, document.activeElement), isStopped: false};
  const onFocusIn = (event: FocusEvent): void => {
    watch.last = readEarlyFocus(track, event.target);
  };
  // A press forgets it. A press on a control records that control again as it takes focus.
  const onPointerDown = (): void => {
    watch.last = undefined;
  };
  const stop = (): void => {
    watch.isStopped = true;
    observer.disconnect();
    track?.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('pointerdown', onPointerDown, {capture: true});
  };
  const handOver = (): void => {
    const active = document.activeElement;
    const hasEarlyFocus = active === document.body || (active !== null && track?.contains(active) === true);
    stop();
    uncover();
    onTakeOver();
    const drawer = document.querySelector<HTMLElement>(DRAWER_SELECTOR);
    if (hasEarlyFocus && watch.last?.isVisible === true && drawer !== null) {
      findMatch(drawer, watch.last.key)?.focus({preventScroll: true});
    }
  };
  const check = (): void => {
    const state = root.dataset.sidebarDrawer;
    if (watch.isStopped) {
      return;
    }
    if (state === SIDEBAR_CHROME.earlyDrawer && track?.closest('[inert]') !== null) {
      handOver();
    } else if (state === undefined) {
      stop();
      uncover();
    }
  };
  const observer = new MutationObserver(check);
  observer.observe(root, {
    subtree: true,
    attributes: true,
    attributeFilter: ['inert', 'data-sidebar-drawer']
  });
  track?.addEventListener('focusin', onFocusIn);
  document.addEventListener('pointerdown', onPointerDown, {capture: true});
  // The first look waits for React's commit to end, since handing over renders.
  queueMicrotask(check);
  return {handOver, stop};
}

function readEarlyFocus(track: HTMLElement | undefined, target: EventTarget | null): EarlyFocus | undefined {
  if (!(target instanceof Element) || track?.contains(target) !== true) {
    return undefined;
  }
  const control = target.closest(CONTROL_SELECTOR);
  if (control === null) {
    return undefined;
  }
  return {key: readControlKey(control), isVisible: control.matches(':focus-visible')};
}

/** The one control in `drawer` with `key`, if exactly one has it. */
function findMatch(drawer: HTMLElement, key: string): HTMLElement | undefined {
  const matches = [...drawer.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)].filter(
    control => readControlKey(control) === key
  );
  return matches.length === 1 ? matches[0] : undefined;
}

/**
 * What names a control the same in both drawers, which render it from one tree: a link by where it goes,
 * a notebook row's menu by its notebook, whose title two rows may share, and any other control by its
 * name.
 */
function readControlKey(control: Element): string {
  const href = control.getAttribute('href');
  if (href !== null) {
    return `link ${href}`;
  }
  const notebookId =
    control.closest('li')?.querySelector(':scope > [data-notebook-id]')?.getAttribute('data-notebook-id') ??
    undefined;
  if (notebookId !== undefined) {
    return `row ${notebookId}`;
  }
  return `${control.tagName} ${control.getAttribute('aria-label') ?? control.textContent.trim()}`;
}
