import {parseHotkey} from '@tanstack/react-hotkeys';
import {EARLY_PRESS_OWNER_ATTRIBUTE} from '@typerionlabs/ui';
import {breakpoints} from '@typerionlabs/ui/breakpoints';
import {KEYBOARD_PLATFORM_SCRIPT, readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';
import {SIDEBAR_WIDTH} from '@typerionlabs/ui/sidebar-sizing';

import {parseSidebarPreference} from '#/lib/sidebarBootstrap.ts';
import {SHORTCUTS} from '#/shortcuts.ts';

/*
 * Types.
 */

type ChordModifiers = {
  readonly ctrl: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
};

type SidebarKeyMatching = {
  readonly letter: RegExp;
  readonly latin: RegExp;
  readonly ascii: RegExp;
  readonly printable: RegExp;
  readonly collator: Intl.Collator;
};

type SidebarConfig = {
  readonly storageKey: string;
  readonly columnQuery: string;
  readonly sidebarId: string;
  readonly pressOwnerAttribute: string;
  readonly openLabel: string;
  readonly closeLabel: string;
  readonly earlyDrawer: string;
  readonly earlyDrawerClosing: string;
  readonly liveAttribute: string;
  readonly closedEvent: string;
  readonly closeAttribute: string;
  readonly hotkey: {
    readonly key: string;
    readonly code: string | undefined;
    readonly mac: ChordModifiers;
    readonly other: ChordModifiers;
  };
};

/*
 * Constants.
 */

export const SIDEBAR_HOTKEY = SHORTCUTS.sidebar.keys[0];

export const SIDEBAR_CHROME = {
  storageKey: 'typerion:sidebar',
  columnQuery: `(min-width: ${breakpoints.sidebar})`,
  sidebarId: 'notebooks-sidebar',
  pressOwnerAttribute: EARLY_PRESS_OWNER_ATTRIBUTE,
  openLabel: 'Show sidebar',
  closeLabel: 'Hide sidebar',
  earlyDrawer: 'early',
  earlyDrawerClosing: 'closing',
  liveAttribute: 'data-shell-live',
  closedEvent: 'typerion:early-drawer-closed',
  closeAttribute: 'data-early-drawer-close',
  hotkey: computeSidebarHotkey()
} satisfies SidebarConfig;

/** Pins the stored column width before the body paints, independently of client hydration. */
export const SHELL_HEAD_SCRIPT = `${KEYBOARD_PLATFORM_SCRIPT} (${restoreSidebarChoice.toString()})(${JSON.stringify(SIDEBAR_CHROME.storageKey)}, "open", ${parseSidebarPreference.toString()}, ${JSON.stringify(SIDEBAR_WIDTH)});`;

/** A root reader default must not overwrite an app page's choice when head scripts replay at hydration. */
export const READER_SHELL_HEAD_SCRIPT = `${KEYBOARD_PLATFORM_SCRIPT} if (!document.documentElement.hasAttribute("data-sidebar-default")) { (${restoreSidebarChoice.toString()})(${JSON.stringify(SIDEBAR_CHROME.storageKey)}, "closed", ${parseSidebarPreference.toString()}, ${JSON.stringify(SIDEBAR_WIDTH)}); }`;

/** Runs after the shell markup, before hydration. Theme and citation behavior keep their own owners. */
export const SHELL_SCRIPT = `(${installSidebar.toString()})(${JSON.stringify(SIDEBAR_CHROME)}, ${checkIsSidebarHotkey.toString()}, ${checkIsSidebarKey.toString()}, ${focusSidebarToggle.toString()}, ${readKeyboardPlatform.toString()});`;

/*
 * Helpers.
 */

/** @sideEffect Sets the first-paint column state from browser storage. */
export function restoreSidebarChoice(
  storageKey: string,
  pageDefault: 'open' | 'closed',
  parse: typeof parseSidebarPreference = parseSidebarPreference,
  widths: typeof SIDEBAR_WIDTH = SIDEBAR_WIDTH
): void {
  const root = document.documentElement;
  root.dataset.sidebarDefault = pageDefault;
  let stored: string | undefined;
  try {
    stored = window.localStorage.getItem(storageKey) ?? undefined;
  } catch {
    // The page default remains usable when the browser refuses storage.
  }
  const preference = parse(stored, pageDefault, widths);
  root.dataset.sidebar = preference.sidebar;
  root.style.setProperty('--sidebar-width', `${preference.width}px`);
}

/** @sideEffect Moves a focused sidebar toggle to its visible counterpart. */
export function focusSidebarToggle(
  sidebarId: string,
  sidebar: 'open' | 'closed',
  activeElement: Element | undefined
): void {
  if (!activeElement?.matches('[data-sidebar-toggle]')) {
    return;
  }
  if (sidebar === 'open') {
    document
      .getElementById(sidebarId)
      ?.querySelector<HTMLElement>('[data-sidebar-toggle]')
      ?.focus({preventScroll: true});
    return;
  }
  // A route that is still loading keeps its previous page's bar in the document, hidden. A hidden toggle
  // can't take focus.
  const pageToggles = document.querySelectorAll<HTMLElement>('[data-page-bar] [data-sidebar-toggle]');
  [...pageToggles].find(toggle => toggle.getClientRects().length > 0)?.focus({preventScroll: true});
}

function computeSidebarHotkey(): SidebarConfig['hotkey'] {
  const mac = parseHotkey(SIDEBAR_HOTKEY, 'mac');
  const other = parseHotkey(SIDEBAR_HOTKEY, 'windows');
  if (mac.key === undefined || mac.key !== other.key) {
    throw new Error(`The sidebar shortcut must name the same key on every platform.`);
  }
  const pick = ({ctrl, meta, alt, shift}: ChordModifiers): ChordModifiers => ({ctrl, meta, alt, shift});
  return {
    key: mac.key,
    code: /^[A-Z]$/.test(mac.key) ? `Key${mac.key}` : undefined,
    mac: pick(mac),
    other: pick(other)
  };
}

function checkIsSidebarHotkey(
  event: KeyboardEvent,
  hotkey: SidebarConfig['hotkey'],
  chord: ChordModifiers,
  matching: SidebarKeyMatching,
  checkKey: typeof checkIsSidebarKey
): boolean {
  const compositionKeyCode = 229;
  if (
    event.isComposing ||
    event.keyCode === compositionKeyCode ||
    event.key === 'Process' ||
    event.key === 'Unidentified'
  ) {
    return false;
  }
  const isModified =
    event.ctrlKey === chord.ctrl &&
    event.metaKey === chord.meta &&
    event.altKey === chord.alt &&
    event.shiftKey === chord.shift;
  return isModified && checkKey(event, hotkey, matching);
}

function checkIsSidebarKey(
  event: KeyboardEvent,
  hotkey: SidebarConfig['hotkey'],
  matching: SidebarKeyMatching
): boolean {
  const key = event.key.normalize('NFC');
  if (key === hotkey.key || (matching.letter.test(key) && matching.collator.compare(key, hotkey.key) === 0)) {
    return true;
  }
  if (event.code !== hotkey.code) {
    return false;
  }
  if (key === 'Dead') {
    return true;
  }
  // Mod+B keeps Latin layout keys logical and uses physical positions only for other printable keys.
  return matching.printable.test(key) && !matching.ascii.test(key) && !matching.latin.test(key);
}

/**
 * Self-contained because the server embeds this function, not a client-module dependency graph.
 * @sideEffect Adopts stored column visibility and owns the drawer until React takes over.
 */
function installSidebar(
  config: SidebarConfig,
  checkHotkey: typeof checkIsSidebarHotkey,
  checkKey: typeof checkIsSidebarKey,
  focusToggle: typeof focusSidebarToggle,
  readPlatform: typeof readKeyboardPlatform
): void {
  const root = document.documentElement;
  const column = window.matchMedia(config.columnQuery);
  const syncToggles = (): void => {
    const isColumn = column.matches;
    root.setAttribute(config.pressOwnerAttribute, isColumn ? '' : config.sidebarId);
    const isShown = isColumn
      ? root.dataset.sidebar === 'open'
      : root.dataset.sidebarDrawer === config.earlyDrawer;
    for (const toggle of document.querySelectorAll('[data-sidebar-toggle]')) {
      toggle.setAttribute('aria-expanded', String(isShown));
      // The hidden column control keeps its fixed name through hydration.
      toggle.setAttribute(
        'aria-label',
        isShown || !toggle.closest('[data-page-bar]') ? config.closeLabel : config.openLabel
      );
    }
  };
  const toggle = (): void => {
    const activeElement = document.activeElement ?? undefined;
    const isOpening = root.dataset.sidebar !== 'open';
    if (isOpening) {
      root.dataset.sidebar = 'open';
    } else {
      root.dataset.sidebar = 'closed';
    }
    try {
      const choice = isOpening ? 'open' : 'closed';
      const width = window.localStorage.getItem(config.storageKey)?.split(':')[1];
      window.localStorage.setItem(config.storageKey, width === undefined ? choice : `${choice}:${width}`);
    } catch {
      // The current page still works when storage is unavailable.
    }
    syncToggles();
    focusToggle(config.sidebarId, isOpening ? 'open' : 'closed', activeElement);
  };
  const readIsEarlyDrawerOpen = (): boolean => root.dataset.sidebarDrawer === config.earlyDrawer;
  const readTrack = (): HTMLElement | undefined =>
    document.getElementById(config.sidebarId)?.parentElement ?? undefined;
  const readPageBeside = (): readonly Element[] => {
    const track = readTrack();
    return [...(track?.parentElement?.children ?? [])].filter(element => element !== track);
  };
  const slide = (track: HTMLElement, left: number): void => {
    const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.scrollTo({left, behavior: isReduced ? 'auto' : 'smooth'});
  };
  const readShutLeft = (track: HTMLElement): number => track.scrollWidth - track.clientWidth;
  const SHUT_SLACK_PX = 1;
  const motion = {isOpening: false};
  const openEarlyDrawer = (): void => {
    const track = readTrack();
    if (track === undefined) {
      throw new Error('The sidebar drawer needs its rendered track.');
    }
    const isShown = root.hasAttribute('data-sidebar-drawer');
    root.dataset.sidebarDrawer = config.earlyDrawer;
    for (const element of readPageBeside()) {
      element.setAttribute('inert', '');
    }
    track.querySelector<HTMLElement>(`[${config.closeAttribute}]`)?.focus({preventScroll: true});
    motion.isOpening = true;
    syncToggles();
    if (isShown) {
      slide(track, 0);
      return;
    }
    // WebKit needs two laid-out frames before a reopened scroller accepts smooth scrolling.
    track.scrollLeft = readShutLeft(track);
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        if (readIsEarlyDrawerOpen()) {
          slide(track, 0);
        }
      })
    );
  };
  const releasePage = (): void => {
    root.dataset.sidebarDrawer = config.earlyDrawerClosing;
    for (const element of readPageBeside()) {
      element.removeAttribute('inert');
    }
    syncToggles();
    document.dispatchEvent(new Event(config.closedEvent));
    document
      .querySelector<HTMLElement>('[data-page-bar] [data-sidebar-toggle]')
      ?.focus({preventScroll: true});
  };
  const closeEarlyDrawer = (): void => {
    const track = readTrack();
    releasePage();
    if (track === undefined || column.matches) {
      delete root.dataset.sidebarDrawer;
      return;
    }
    motion.isOpening = false;
    if (track.scrollLeft >= readShutLeft(track) - SHUT_SLACK_PX) {
      delete root.dataset.sidebarDrawer;
      return;
    }
    slide(track, readShutLeft(track));
  };
  document.addEventListener(
    'scroll',
    event => {
      const track = readTrack();
      if (track === undefined || event.target !== track) {
        return;
      }
      if (track.scrollLeft <= 0) {
        motion.isOpening = false;
        return;
      }
      if (motion.isOpening || track.scrollLeft < readShutLeft(track) - SHUT_SLACK_PX) {
        return;
      }
      if (readIsEarlyDrawerOpen()) {
        releasePage();
      }
      delete root.dataset.sidebarDrawer;
    },
    {capture: true}
  );
  document.addEventListener(
    'click',
    event => {
      const target = event.target instanceof Element ? event.target : undefined;
      if (readIsEarlyDrawerOpen() && target?.closest(`[${config.closeAttribute}]`)) {
        event.stopImmediatePropagation();
        closeEarlyDrawer();
        return;
      }
      if (root.hasAttribute(config.liveAttribute) || !target?.closest('[data-sidebar-toggle]')) {
        return;
      }
      // The bootstrap consumes the press, so React must not replay it as another toggle.
      event.stopImmediatePropagation();
      if (column.matches) {
        toggle();
      } else {
        openEarlyDrawer();
      }
    },
    {capture: true}
  );
  const chord = readPlatform() === 'mac' ? config.hotkey.mac : config.hotkey.other;
  const matching: SidebarKeyMatching = {
    letter: /^\p{Letter}$/u,
    latin: /^\p{Script_Extensions=Latin}$/u,
    ascii: /^[!-~]$/,
    printable: /^.$/su,
    collator: new Intl.Collator(undefined, {sensitivity: 'accent'})
  };
  document.addEventListener(
    'keydown',
    event => {
      const isHotkey =
        !root.hasAttribute(config.liveAttribute) &&
        checkHotkey(event, config.hotkey, chord, matching, checkKey);
      if (
        isHotkey &&
        !root.hasAttribute(config.liveAttribute) &&
        column.matches &&
        document.getElementById(config.sidebarId) !== null
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        toggle();
        return;
      }
      if (event.key === 'Escape' && readIsEarlyDrawerOpen()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeEarlyDrawer();
      }
    },
    {capture: true}
  );
  column.addEventListener('change', () => {
    if (column.matches && root.hasAttribute('data-sidebar-drawer')) {
      closeEarlyDrawer();
    }
    syncToggles();
  });
  syncToggles();
}
