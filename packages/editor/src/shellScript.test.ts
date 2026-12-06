import {expect, onTestFinished, test, vi} from 'vitest';

import {
  focusSidebarToggle,
  READER_SHELL_HEAD_SCRIPT,
  SHELL_HEAD_SCRIPT,
  SIDEBAR_CHROME
} from '#/shellScript.ts';

/*
 * Tests.
 */

test.each([
  {page: 'app', script: SHELL_HEAD_SCRIPT, fallback: 'open'},
  {page: 'published', script: READER_SHELL_HEAD_SCRIPT, fallback: 'closed'}
] as const)('$page uses the stored choice or its page default before paint', ({script, fallback}) => {
  preserveSidebar();
  for (const stored of ['open', 'closed', undefined, 'invalid']) {
    delete document.documentElement.dataset.sidebarDefault;
    if (stored === undefined) {
      localStorage.removeItem(SIDEBAR_CHROME.storageKey);
    } else {
      localStorage.setItem(SIDEBAR_CHROME.storageKey, stored);
    }
    runScript(script);
    expect(document.documentElement.dataset.sidebar).toBe(
      stored === 'open' || stored === 'closed' ? stored : fallback
    );
  }
});

test.each([
  {script: SHELL_HEAD_SCRIPT, fallback: 'open'},
  {script: READER_SHELL_HEAD_SCRIPT, fallback: 'closed'}
] as const)('blocked storage falls back to $fallback without failing', ({script, fallback}) => {
  preserveSidebar();
  delete document.documentElement.dataset.sidebarDefault;
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage is blocked.', 'SecurityError');
  });
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  runScript(script);
  expect(document.documentElement.dataset.sidebar).toBe(fallback);
});

test('replaying the reader bootstrap keeps the app default and an explicit stored choice', () => {
  preserveSidebar();
  for (const choice of ['open', 'closed', undefined]) {
    if (choice === undefined) {
      localStorage.removeItem(SIDEBAR_CHROME.storageKey);
    } else {
      localStorage.setItem(SIDEBAR_CHROME.storageKey, choice);
    }
    runScript(SHELL_HEAD_SCRIPT);
    runScript(READER_SHELL_HEAD_SCRIPT);
    expect(document.documentElement.dataset.sidebar).toBe(choice ?? 'open');
    expect(document.documentElement.dataset.sidebarDefault).toBe('open');
  }
});

test('closing the sidebar focuses the shown page toggle past a loading route hidden page', () => {
  document.body.innerHTML = `
    <nav id="notebooks-sidebar"><button data-sidebar-toggle>Hide sidebar</button></nav>
    <main style="display: none !important"><header data-page-bar><button data-sidebar-toggle>Old</button></header></main>
    <main><header data-page-bar><button data-sidebar-toggle>Shown</button></header></main>`;
  onTestFinished(() => document.body.replaceChildren());
  const sidebarToggle = document.querySelector<HTMLElement>('nav [data-sidebar-toggle]')!;
  sidebarToggle.focus();
  focusSidebarToggle('notebooks-sidebar', 'closed', sidebarToggle);
  expect(document.activeElement?.textContent).toBe('Shown');
});

/*
 * Helpers.
 */

/** @sideEffect Executes the same pre-paint script the server embeds. */
function runScript(source: string): void {
  const script = document.createElement('script');
  script.textContent = source;
  document.head.append(script);
  script.remove();
}

/** @sideEffect Restores the browser's sidebar preference after the test. */
function preserveSidebar(): void {
  const stored = localStorage.getItem(SIDEBAR_CHROME.storageKey);
  const {sidebar, sidebarDefault} = document.documentElement.dataset;
  onTestFinished(() => {
    if (stored === null) {
      localStorage.removeItem(SIDEBAR_CHROME.storageKey);
    } else {
      localStorage.setItem(SIDEBAR_CHROME.storageKey, stored);
    }
    for (const [key, value] of Object.entries({sidebar, sidebarDefault})) {
      if (value === undefined) {
        delete document.documentElement.dataset[key];
      } else {
        document.documentElement.dataset[key] = value;
      }
    }
  });
}
