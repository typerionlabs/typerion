import type {Locator, Page} from '@playwright/test';

import {openNotebookText, waitForRuntimeIdle, waitForStillPage} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

const HINT = 'Escape, then Tab leaves the editor.';
const NOTEBOOK = `---
typerion: 1
title: Editor status
summary: ""
---

\`\`\`ts {#answer}
export const answer = 42;
\`\`\`

<!-- cell notes -->
A Markdown cell with the same keyboard exit.
`;
const TAB_LIMIT = 60;
const HEIGHT = 850;
const GEOMETRY_DECIMALS = 3;
const CASES = (['standard', 'vim'] as const).flatMap(keys =>
  (['light', 'dark'] as const).flatMap(scheme => [1440, 390, 320].map(width => ({keys, scheme, width})))
);

for (const {keys, scheme, width} of CASES) {
  test(`${keys}, ${scheme}, ${width}px keeps code and Markdown guidance local and still`, async ({
    page
  }, info) => {
    await page.setViewportSize({width, height: HEIGHT});
    await page.emulateMedia({colorScheme: scheme});
    await page.addInitScript(keys => localStorage.setItem('typerion:key-bindings', keys), keys);
    await openNotebookText(page, 'editor-status.typerion.md', NOTEBOOK);
    await page.getByRole('button', {name: 'Edit text of cell notes', exact: true}).click();
    await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
    await waitForRuntimeIdle(page);
    for (const cell of ['answer', 'notes']) {
      const editor = page.getByRole('textbox', {name: `Source of cell ${cell}`, exact: true});
      const host = page.getByRole('article', {name: `Cell ${cell}`, exact: true});
      const hint = host.locator('[data-keyboard-hint]');
      const mode = host.locator('[data-editor-vim-mode]');
      await editor.click();
      await expect(hint).toHaveCount(0);
      await expect(editor).toHaveAccessibleDescription(/Tab indents.*Escape, then Tab/);
      if (keys === 'vim') {
        await expect(mode).toHaveText('--NORMAL--');
        await page.keyboard.press('i');
        await expect(mode).toHaveText('--INSERT--');
      }
      await waitForStillPage(page);
      const before = await readPagePlace(host);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Tab');
      await expect(editor).not.toBeFocused();
      await waitForStillPage(page);
      await startShifts(page);
      await tabBackTo(page, editor);
      await expect(hint).toBeVisible();
      await expect(hint).toHaveText(HINT);
      expect(await readPagePlace(host)).toEqual(before);
      await waitForStillPage(page);
      expect(await stopShifts(page)).toEqual([]);
      const geometry = await hint.evaluate(element => {
        const hint = element.getBoundingClientRect();
        const editor = element.closest('[data-cell-editor]')!.getBoundingClientRect();
        const mode = element.parentElement!.querySelector<HTMLElement>('[data-editor-vim-mode]')!;
        return {
          left: hint.left,
          right: hint.right,
          bottom: hint.bottom,
          editorLeft: editor.left,
          editorRight: editor.right,
          editorBottom: editor.bottom,
          modeRight:
            mode.hidden ||
            mode.getBoundingClientRect().top >= element.parentElement!.getBoundingClientRect().bottom
              ? editor.left
              : mode.getBoundingClientRect().right
        };
      });
      expect(geometry.left).toBeGreaterThanOrEqual(geometry.modeRight);
      expect(geometry.right).toBeLessThanOrEqual(geometry.editorRight);
      expect(geometry.bottom).toBeCloseTo(geometry.editorBottom, GEOMETRY_DECIMALS);
      const filename = `r302-a-${info.project.name}-${width}-${scheme}-${keys}-${cell}.png`;
      await page.screenshot({
        path: process.env.TYPERION_PROOF_DIR
          ? `${process.env.TYPERION_PROOF_DIR}/${filename}`
          : info.outputPath(filename)
      });
      await page.keyboard.press('Escape');
      await expect(hint).toHaveCount(0);
      if (keys === 'vim') {
        await expect(mode).toHaveText('--NORMAL--');
      }
      await page.keyboard.press('Tab');
      await expect(editor).not.toBeFocused();
      await expect(mode).toBeHidden();
      await editor.click();
      await expect(hint).toHaveCount(0);
    }
    for (const cell of ['answer', 'notes']) {
      const editor = page.getByRole('textbox', {name: `Source of cell ${cell}`, exact: true});
      const hint = page
        .getByRole('article', {name: `Cell ${cell}`, exact: true})
        .locator('[data-keyboard-hint]');
      await editor.click();
      await expect(hint).toHaveCount(0);
      if (keys === 'vim') {
        await page.keyboard.press('i');
      }
      await page.keyboard.press('ControlOrMeta+End');
      await page.keyboard.press('Tab');
      await expect(editor).toBeFocused();
      await expect(hint).toBeVisible();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Tab');
      await expect(editor).not.toBeFocused();
    }
    await page.emulateMedia({forcedColors: 'active'});
    const editor = page.getByRole('textbox', {name: 'Source of cell notes', exact: true});
    await editor.click();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-keyboard-hint]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

/** Where `host` sits on the page, so a keyboard focus that scrolls the page doesn't read as a shift. */
async function readPagePlace(host: Locator): Promise<{x: number; y: number; width: number; height: number}> {
  return host.evaluate(element => {
    const box = element.getBoundingClientRect();
    return {x: box.x + window.scrollX, y: box.y + window.scrollY, width: box.width, height: box.height};
  });
}

async function tabBackTo(page: Page, target: Locator): Promise<void> {
  for (let attempt = 0; attempt < TAB_LIMIT; attempt += 1) {
    if (await page.locator('.cm-content:focus').count()) {
      await page.keyboard.press('Escape');
    }
    await page.keyboard.press('Shift+Tab');
    if (await target.evaluate(element => element === document.activeElement)) {
      return;
    }
  }
  throw new Error('Keyboard focus did not return to the editor.');
}

async function startShifts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = {values: [] as number[], observer: undefined as PerformanceObserver | undefined};
    if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
      state.observer = new PerformanceObserver(entries => {
        state.values = state.values.concat(
          entries.getEntries().map(entry => Reflect.get(entry, 'value') as number)
        );
      });
      state.observer.observe({type: 'layout-shift'});
    }
    Reflect.set(window, 'editorStatusShifts', state);
  });
}

async function stopShifts(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const state = Reflect.get(window, 'editorStatusShifts') as {
      values: number[];
      observer?: PerformanceObserver;
    };
    state.observer?.disconnect();
    return state.values;
  });
}
