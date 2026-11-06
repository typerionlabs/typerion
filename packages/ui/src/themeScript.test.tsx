import '#/index.css';
import {afterEach, beforeAll, expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {renderOnServer} from '#/hydration.fixture.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';
import {PALETTE} from '#/palette.ts';
import {chooseTheme, computeNextThemeOverride, THEME_SCRIPT} from '#/themeScript.ts';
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
  await emulateReaderMode('light');
});

test('choosing a theme on a page without the head script says what it needs', () => {
  const pageWindow = window as unknown as Record<string, unknown>;
  Reflect.deleteProperty(pageWindow, INSTALLED_KEY);
  onTestFinished(() => {
    pageWindow[INSTALLED_KEY] = true;
  });

  expect(() => chooseTheme('dark')).toThrow(/THEME_SCRIPT/);
});

test('flipping away from the system theme pins it, and flipping back follows the system again', () => {
  expect(computeNextThemeOverride('light', undefined)).toBe('dark');
  expect(computeNextThemeOverride('dark', undefined)).toBe('light');
  expect(computeNextThemeOverride('light', 'dark')).toBeUndefined();
  expect(computeNextThemeOverride('dark', 'dark')).toBe('light');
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

/*
 * Helpers.
 */

/**
 * Runs the head script in `pageDocument`, as its head does.
 * @sideEffect Adds the script to the document's head.
 */
function runHeadScript(pageDocument: Document): void {
  const script = pageDocument.createElement('script');
  script.textContent = THEME_SCRIPT;
  pageDocument.head.append(script);
}
