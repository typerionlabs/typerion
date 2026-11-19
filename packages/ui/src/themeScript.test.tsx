import '#/index.css';
import {afterEach, beforeAll, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {renderOnServer} from '#/hydration.fixture.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';
import {PALETTE} from '#/palette.ts';
import {
  chooseTheme,
  computeNextThemeOverride,
  readThemeChoice,
  restoreThemeChoice,
  SHOWN_THEME_EXPRESSION,
  subscribeUserThemeChoices,
  THEME_SCRIPT
} from '#/themeScript.ts';
import {ThemeToggle} from '#/ThemeToggle.tsx';

/*
 * Constants.
 */

const STORAGE_KEY = 'typerion:theme';

/** Where the head script says it has run. */
const INSTALLED_KEY = '__typerionTheme';

/*
 * Tests.
 */

// The page runs the head script once, as a page does. Each test then starts from the system's theme, as
// another tab's unpinning would leave it, through a storage event.
beforeAll(() => {
  runHeadScript(document);
});

afterEach(async () => {
  localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new StorageEvent('storage', {key: STORAGE_KEY}));
  document.documentElement.classList.remove('light', 'dark');
  startPageLoad();
  await emulateReaderMode('light');
});

test('choosing a theme on a page without the head script says what it needs', () => {
  const pageWindow = window as unknown as Record<string, unknown>;
  Reflect.deleteProperty(pageWindow, INSTALLED_KEY);
  const installed = pageWindow[INSTALLED_KEY];
  onTestFinished(() => {
    pageWindow[INSTALLED_KEY] = installed;
  });

  expect(() => chooseTheme('dark')).toThrow(/THEME_SCRIPT/);
  expect(() => restoreThemeChoice('dark')).toThrow(/THEME_SCRIPT/);
});

test('flipping away from the system theme pins it, and flipping back follows the system again', () => {
  expect(computeNextThemeOverride('light', undefined)).toBe('dark');
  expect(computeNextThemeOverride('dark', undefined)).toBe('light');
  expect(computeNextThemeOverride('light', 'dark')).toBeUndefined();
  expect(computeNextThemeOverride('dark', 'dark')).toBe('light');
});

test("an inline script reads the shown theme: the pinned one, or else the system's", async () => {
  const readShown = () => {
    const script = document.createElement('script');
    script.textContent = `document.currentScript.dataset.shown = ${SHOWN_THEME_EXPRESSION};`;
    document.body.append(script);
    script.remove();
    return script.dataset.shown;
  };
  const root = document.documentElement.classList;

  expect(readShown()).toBe('light');
  await emulateReaderMode('dark');
  expect(readShown()).toBe('dark');
  root.add('light');
  expect(readShown()).toBe('light');
  root.replace('light', 'dark');
  await emulateReaderMode('light');
  expect(readShown()).toBe('dark');
});

test('the head script pins a stored theme and its theme-color as a page loads', async () => {
  localStorage.setItem(STORAGE_KEY, 'dark');
  const frame = document.createElement('iframe');
  document.body.append(frame);
  onTestFinished(() => frame.remove());
  const loaded = frame.contentDocument;
  if (loaded === null) {
    throw new Error('The frame has no document.');
  }

  runHeadScript(loaded);

  expect(loaded.documentElement.classList.contains('dark')).toBe(true);
  expect(loaded.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(PALETTE.dark.page);
});

test('a toggle flips the theme from the server markup, before hydration, and its name follows', async () => {
  renderOnServer(<ThemeToggle />);

  await expect.element(page.getByRole('button', {name: 'Dark mode'})).toBeInTheDocument();
  await userEvent.click(page.getByRole('button', {name: 'Dark mode'}));

  expect(document.documentElement.classList.contains('dark')).toBe(true);
  expect(localStorage.getItem(STORAGE_KEY)).toBe('dark');
  await expect.element(page.getByRole('button', {name: 'Light mode'})).toBeInTheDocument();
  await userEvent.click(page.getByRole('button', {name: 'Light mode'}));
  expect(document.documentElement.classList.contains('dark')).toBe(false);
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
});

test('a toggle names the system theme it would leave, and choosing the system theme unpins it', async () => {
  await emulateReaderMode('dark');
  const screen = await render(<ThemeToggle />);

  await expect.element(screen.getByRole('button', {name: 'Light mode'})).toBeInTheDocument();
  chooseTheme('light');
  expect(document.documentElement.classList.contains('light')).toBe(true);
  await expect.element(screen.getByRole('button', {name: 'Dark mode'})).toBeInTheDocument();
  chooseTheme('dark');
  expect(document.documentElement.classList.contains('light')).toBe(false);
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
});

test('only user choices emit, while restore pins even the system theme', async () => {
  await emulateReaderMode('light');
  const onChange = vi.fn();
  const unsubscribe = subscribeUserThemeChoices(onChange);
  onTestFinished(unsubscribe);
  restoreThemeChoice('light');
  expect(readThemeChoice()).toBe('light');
  expect(localStorage.getItem(STORAGE_KEY)).toBe('light');
  expect(onChange).not.toHaveBeenCalled();
  chooseTheme('light');
  expect(readThemeChoice()).toBeUndefined();
  expect(onChange).toHaveBeenCalledExactlyOnceWith(undefined);
  restoreThemeChoice('dark');
  expect(readThemeChoice()).toBe('dark');
  expect(onChange).toHaveBeenCalledTimes(1);
  localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new StorageEvent('storage', {key: STORAGE_KEY}));
  expect(readThemeChoice()).toBeUndefined();
  await emulateReaderMode('dark');
  expect(onChange).toHaveBeenCalledTimes(1);
});

test('the head-script toggle reports user choices and unsubscribe stops reports', async () => {
  const onChange = vi.fn();
  const unsubscribe = subscribeUserThemeChoices(onChange);
  onTestFinished(unsubscribe);
  renderOnServer(<ThemeToggle />);
  await userEvent.click(page.getByRole('button', {name: 'Dark mode'}));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('dark');
  unsubscribe();
  await userEvent.click(page.getByRole('button', {name: 'Light mode'}));
  expect(readThemeChoice()).toBeUndefined();
  expect(onChange).toHaveBeenCalledTimes(1);
});

test('a toggle before anything subscribes reaches the first subscriber once', async () => {
  renderOnServer(<ThemeToggle />);
  await userEvent.click(page.getByRole('button', {name: 'Dark mode'}));
  const first = vi.fn();
  onTestFinished(subscribeUserThemeChoices(first));
  expect(first).toHaveBeenCalledExactlyOnceWith('dark');
  const second = vi.fn();
  onTestFinished(subscribeUserThemeChoices(second));
  expect(second).not.toHaveBeenCalled();
});

test('a pin restored or followed from another tab is never reported as this page’s choice', () => {
  restoreThemeChoice('dark');
  localStorage.setItem(STORAGE_KEY, 'light');
  window.dispatchEvent(new StorageEvent('storage', {key: STORAGE_KEY}));
  const onChange = vi.fn();
  onTestFinished(subscribeUserThemeChoices(onChange));
  expect(onChange).not.toHaveBeenCalled();
});

test('a toggle while subscribed reaches its subscribers and is never kept for a later one', async () => {
  const first = vi.fn();
  onTestFinished(subscribeUserThemeChoices(first));
  renderOnServer(<ThemeToggle />);
  await userEvent.click(page.getByRole('button', {name: 'Dark mode'}));
  expect(first).toHaveBeenCalledExactlyOnceWith('dark');
  const later = vi.fn();
  onTestFinished(subscribeUserThemeChoices(later));
  expect(later).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

/**
 * Clears what the head script kept of earlier choices, as a fresh page load starts with none.
 * @sideEffect Replaces the head script's record on `window`.
 */
function startPageLoad(): void {
  (window as unknown as Record<string, unknown>)[INSTALLED_KEY] = {};
}

/**
 * Runs the head script in `pageDocument`, as its head does.
 * @sideEffect Adds the script to the document's head.
 */
function runHeadScript(pageDocument: Document): void {
  const script = pageDocument.createElement('script');
  script.textContent = THEME_SCRIPT;
  pageDocument.head.append(script);
}
