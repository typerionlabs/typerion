/*
 * The page follows the reader's system theme until they pick the other one, which then sticks. A head
 * script pins that choice as the `light` or `dark` class on `<html>` before the first paint, so a pinned
 * page never flashes the system's theme, and it handles every theme toggle's press, so a toggle works
 * from the server's markup, before the page's code loads.
 */

import {useSyncExternalStore} from 'react';

import {PALETTE} from '#/palette.ts';
import type {ColorScheme} from '#/palette.ts';

/*
 * Types.
 */

/** The reader's pinned theme, or `undefined` while the page follows the system's. */
type ThemeOverride = ColorScheme | undefined;

/**
 * What the head script keeps on `window` for this page load: a user choice made before anything
 * subscribed, until the first subscriber takes it.
 */
type ThemeRecord = {pending?: {readonly choice: ThemeOverride}; isTaken?: boolean};

type ThemeConfig = {
  readonly storageKey: string;
  readonly choiceEvent: string;
  readonly restoreEvent: string;
  readonly userChoiceEvent: string;
  readonly installedKey: string;
  readonly toggleAttribute: string;
  readonly pageBackgrounds: Readonly<Record<ColorScheme, string>>;
  readonly fragmentKey?: string;
};

/*
 * Constants.
 */

const THEME_STORAGE_KEY = 'typerion:theme';

/** The event that asks the head script for a theme outright, whose `detail` is the theme. */
const THEME_CHOICE_EVENT = 'typerion:choose-theme';
const THEME_RESTORE_EVENT = 'typerion:restore-theme';
const THEME_USER_CHOICE_EVENT = 'typerion:user-theme-choice';

/** Set on `window` once the head script runs, so a toggle on a page without it says so. */
const THEME_INSTALLED_KEY = '__typerionTheme';

/** On every theme toggle, which the head script finds by it. */
export const THEME_TOGGLE_ATTRIBUTE = 'data-theme-toggle';

const DARK_QUERY = '(prefers-color-scheme: dark)';

const PINNED_CLASSES: readonly ColorScheme[] = ['light', 'dark'];

/**
 * The script for the page's `<head>`. It's inline so the pinned theme and the browser's `theme-color`
 * apply before the first paint, and so toggles work before the page's code loads. `<html>` takes
 * `suppressHydrationWarning`, since the script writes its class before React hydrates it.
 */
export const THEME_SCRIPT = createThemeScript({});

/**
 * The theme the page shows, `'light'` or `'dark'`, as an expression an inline script embeds: the class
 * `THEME_SCRIPT` pins, or else the system's. It reads what `useShownTheme` reads, before any code loads.
 */
export const SHOWN_THEME_EXPRESSION = `(document.documentElement.classList.contains('dark')||!document.documentElement.classList.contains('light')&&matchMedia(${JSON.stringify(DARK_QUERY)}).matches?'dark':'light')`;

/*
 * Hooks.
 */

/** The theme the page shows, kept current. The server knows none, and renders the light one. */
export function useShownTheme(): ColorScheme {
  return useSyncExternalStore(subscribeToShownTheme, readShownTheme, readServerTheme);
}

/*
 * Helpers.
 */

/**
 * Builds the head script, optionally accepting a pinned theme from a URL fragment field. The field is
 * consumed before paint. Other fragment fields and the current history entry stay intact.
 */
export function createThemeScript({fragmentKey}: {fragmentKey?: string}): string {
  return `(${installTheme.toString()})(${JSON.stringify({
    storageKey: THEME_STORAGE_KEY,
    choiceEvent: THEME_CHOICE_EVENT,
    restoreEvent: THEME_RESTORE_EVENT,
    userChoiceEvent: THEME_USER_CHOICE_EVENT,
    installedKey: THEME_INSTALLED_KEY,
    toggleAttribute: THEME_TOGGLE_ATTRIBUTE,
    pageBackgrounds: {light: PALETTE.light.page, dark: PALETTE.dark.page},
    fragmentKey
  } satisfies ThemeConfig)}, ${computeNextThemeOverride.toString()}, ${checkIsThemeChoice.toString()});`;
}

/** What a theme toggle is called: where it takes the page from the theme it shows. */
export function computeThemeToggleLabel(shownTheme: ColorScheme): string {
  return shownTheme === 'light' ? 'Dark mode' : 'Light mode';
}

/**
 * Pins `theme`, as a settings page chooses it outright. Choosing the system's own theme unpins it, so
 * the page follows the system again.
 * @sideEffect Asks the head script, which stores the choice and redraws the page.
 */
export function chooseTheme(theme: ColorScheme): void {
  checkThemeScript();
  document.dispatchEvent(new CustomEvent(THEME_CHOICE_EVENT, {detail: theme}));
}

/** @sideEffect Reads the pinned choice, including when storage is blocked. */
export function readThemeChoice(browser: Window = window): ColorScheme | undefined {
  return PINNED_CLASSES.find(theme => browser.document.documentElement.classList.contains(theme));
}

/** @sideEffect Restores a choice without reporting a user action. */
export function restoreThemeChoice(choice: ColorScheme | undefined, browser: Window = window): void {
  checkThemeScript(browser);
  browser.document.dispatchEvent(new CustomEvent(THEME_RESTORE_EVENT, {detail: {choice}}));
}

/**
 * Reports this page's user theme choices: each one made while subscribed, and, to the first subscriber
 * only and once, the latest one made before anything subscribed, such as a toggle before hydration. A pin
 * restored from storage, by `restoreThemeChoice` or from another tab, is never a user choice.
 * @sideEffect Listens for choices, and takes the head script's record of an earlier one.
 */
export function subscribeUserThemeChoices(
  onChange: (choice: ColorScheme | undefined) => void,
  browser: Window = window
): () => void {
  const listener = (event: Event) => {
    const detail: unknown = (event as CustomEvent<unknown>).detail;
    if (checkIsThemeChoice(detail)) {
      onChange(detail.choice);
    }
  };
  browser.document.addEventListener(THEME_USER_CHOICE_EVENT, listener);
  const earlier = takeEarlierChoice(browser);
  if (earlier !== undefined) {
    onChange(earlier.choice);
  }
  return () => browser.document.removeEventListener(THEME_USER_CHOICE_EVENT, listener);
}

/** Throws unless the head script runs on this page, without which no toggle does anything. */
export function checkThemeScript(browser: Window = window): void {
  if (!(THEME_INSTALLED_KEY in browser)) {
    throw new Error("Theme toggles need `THEME_SCRIPT` inline in the page's <head>, which handles them.");
  }
}

/**
 * The override after a reader flips the shown theme. Landing back on the system's theme clears it, so
 * following the system is the implicit third state. Self-contained, since the head script embeds it.
 */
export function computeNextThemeOverride(
  systemTheme: ColorScheme,
  override: ColorScheme | undefined
): ColorScheme | undefined {
  const shownTheme = override ?? systemTheme;
  const nextTheme: ColorScheme = shownTheme === 'light' ? 'dark' : 'light';
  return nextTheme === systemTheme ? undefined : nextTheme;
}

/** @sideEffect Takes the head script's record of a choice made before anything subscribed, at most once. */
function takeEarlierChoice(browser: Window): {readonly choice: ThemeOverride} | undefined {
  const record = (browser as unknown as Record<string, unknown>)[THEME_INSTALLED_KEY];
  if (typeof record !== 'object' || record === null) {
    return undefined;
  }
  const kept = record as ThemeRecord;
  const earlier = kept.pending;
  kept.isTaken = true;
  kept.pending = undefined;
  return earlier;
}

/** The theme `<html>` shows: its pinned class, or else the system's. */
function readShownTheme(): ColorScheme {
  const root = document.documentElement.classList;
  const pinned = PINNED_CLASSES.find(theme => root.contains(theme));
  if (pinned !== undefined) {
    return pinned;
  }
  return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
}

function readServerTheme(): ColorScheme {
  return 'light';
}

/**
 * Calls `onChange` whenever the shown theme may have changed, from a toggle or the system.
 * @sideEffect Observes `<html>`'s class and the system's color scheme. Returns the stop.
 */
function subscribeToShownTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {attributes: true, attributeFilter: ['class']});
  const darkQuery = window.matchMedia(DARK_QUERY);
  darkQuery.addEventListener('change', onChange);
  return () => {
    observer.disconnect();
    darkQuery.removeEventListener('change', onChange);
  };
}

/**
 * Pins the stored theme on `<html>`, keeps `theme-color` on the shown theme's page background, and
 * makes every toggle flip the theme. Listeners sit on the document, in the capture phase, before
 * React, which holds back a click on a part of the page still hydrating. Another tab's choice arrives
 * as a storage event, which this tab follows without storing it again. Self-contained, since the head
 * script embeds its source.
 * @sideEffect Reads and writes storage, writes `<html>`'s class and the `theme-color` meta, and
 * registers listeners.
 */
function installTheme(
  config: ThemeConfig,
  computeNext: (systemTheme: ColorScheme, override: ThemeOverride) => ThemeOverride,
  checkChoice: (value: unknown) => value is {readonly choice: ThemeOverride}
): void {
  const root = document.documentElement;
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const readSystemTheme = (): ColorScheme => (darkQuery.matches ? 'dark' : 'light');
  const readStored = (): ThemeOverride => {
    try {
      const stored = window.localStorage.getItem(config.storageKey);
      return stored === 'light' || stored === 'dark' ? stored : undefined;
    } catch {
      return undefined;
    }
  };
  // The script's own state: the reader's override, replaced on every choice.
  let override = readStored();
  const readThemeColor = (): Element => {
    const found = document.querySelector('meta[name="theme-color"]');
    if (found !== null) {
      return found;
    }
    const created = document.createElement('meta');
    created.setAttribute('name', 'theme-color');
    document.head.append(created);
    return created;
  };
  const render = (): void => {
    root.classList.remove('light', 'dark');
    if (override !== undefined) {
      root.classList.add(override);
    }
    readThemeColor().setAttribute('content', config.pageBackgrounds[override ?? readSystemTheme()]);
  };
  const keep = (next: ThemeOverride): void => {
    override = next;
    try {
      if (next === undefined) {
        window.localStorage.removeItem(config.storageKey);
      } else {
        window.localStorage.setItem(config.storageKey, next);
      }
    } catch {
      // A browser that refuses storage still shows the choice, and forgets it on the next page.
    }
    render();
  };
  const keepUserChoice = (next: ThemeOverride): void => {
    keep(next);
    // Installed below, before any press can reach here.
    const record = (window as unknown as Record<string, ThemeRecord>)[config.installedKey] as ThemeRecord;
    if (record.isTaken !== true) {
      record.pending = {choice: next};
    }
    document.dispatchEvent(new CustomEvent(config.userChoiceEvent, {detail: {choice: next}}));
  };
  document.addEventListener(
    'click',
    event => {
      const toggle =
        event.target instanceof Element ? event.target.closest(`[${config.toggleAttribute}]`) : null;
      if (toggle !== null) {
        keepUserChoice(computeNext(readSystemTheme(), override));
      }
    },
    {capture: true}
  );
  document.addEventListener(config.choiceEvent, event => {
    const chosen = (event as CustomEvent<unknown>).detail;
    if (chosen === 'light' || chosen === 'dark') {
      keepUserChoice(chosen === readSystemTheme() ? undefined : chosen);
    }
  });
  document.addEventListener(config.restoreEvent, event => {
    const detail: unknown = (event as CustomEvent<unknown>).detail;
    if (checkChoice(detail)) {
      keep(detail.choice);
    }
  });
  window.addEventListener('storage', event => {
    if (event.key === config.storageKey) {
      override = readStored();
      render();
    }
  });
  darkQuery.addEventListener('change', render);
  (window as unknown as Record<string, ThemeRecord>)[config.installedKey] = {};
  if (config.fragmentKey === undefined) {
    render();
    return;
  }
  const fragmentFields = window.location.hash.slice(1).split('&');
  const fieldPrefix = `${config.fragmentKey}=`;
  const carriedField = fragmentFields.findLast(field => field.startsWith(fieldPrefix));
  const carriedTheme = carriedField?.slice(carriedField.indexOf('=') + 1);
  if (carriedField !== undefined) {
    const remaining = fragmentFields.filter(field => !field.startsWith(fieldPrefix)).join('&');
    const hash = remaining === '' ? '' : `#${remaining}`;
    window.history.replaceState(
      window.history.state,
      '',
      window.location.href.slice(0, -window.location.hash.length) + hash
    );
  }
  if (carriedTheme === 'light' || carriedTheme === 'dark') {
    keep(carriedTheme);
  } else {
    render();
  }
}

function checkIsThemeChoice(value: unknown): value is {readonly choice: ThemeOverride} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'choice' in value &&
    (value.choice === undefined || value.choice === 'light' || value.choice === 'dark')
  );
}
