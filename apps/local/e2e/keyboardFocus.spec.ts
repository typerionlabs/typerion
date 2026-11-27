import type {Locator, Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const TAB_LIMIT = 60;
const NOTEBOOK = `---
typerion: 1
title: Keyboard route
summary: ""
---

\`\`\`ts {#answer}
export const answer = 42;
\`\`\`

<!-- cell notes -->
A notebook reached by keyboard.
`;

/*
 * Tests.
 */

test('keyboard-only visitors can find and leave panels, modes, dialogs and cell editors', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await openNotebookText(page, 'keyboard.typerion.md', NOTEBOOK);
  await expect(page.getByRole('article', {name: 'Cell answer', exact: true})).toBeVisible();
  const sidebarToggle = page.getByRole('button', {name: 'Show sidebar', exact: true});
  await tabTo(page, sidebarToggle);
  await page.keyboard.press('Enter');
  const sidebar = page.getByRole('dialog', {name: 'Your notebooks', exact: true});
  await expect(sidebar).toBeVisible();
  await expect(sidebar.locator('button:focus, a[href]:focus')).toBeVisible();
  await expectVisibleFocus(page);
  await page.keyboard.press('Escape');
  await expect(sidebar).toBeHidden();
  await expect(sidebarToggle).toBeFocused();
  await expectVisibleFocus(page);

  await page.setViewportSize({width: 1100, height: 850});
  const dependencies = page.getByRole('button', {name: 'Dependencies', exact: true});
  await tabTo(page, dependencies);
  await page.keyboard.press('Enter');
  const panel = page.getByRole('region', {name: 'Dependencies', exact: true});
  await expect(panel.getByRole('heading', {name: 'Dependencies', exact: true})).toBeFocused();
  await expectVisibleFocus(page);
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', {name: 'Close panel'})).toBeFocused();
  await expectVisibleFocus(page);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(dependencies).toBeFocused();
  await expectVisibleFocus(page);

  const edit = page.getByRole('radio', {name: 'Edit', exact: true});
  const preview = page.getByRole('radio', {name: 'Preview', exact: true});
  await tabTo(page, edit);
  await page.keyboard.press('Tab');
  await expect(edit).toBeChecked();
  await expectVisibleFocus(page);
  await page.keyboard.press('Shift+Tab');
  await expect(edit).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(edit).toBeChecked();
  await page.keyboard.press('Space');
  await expect(preview).toBeChecked();
  await expect(preview).toBeFocused();
  await expectVisibleFocus(page);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(edit).toBeChecked();
  await expectVisibleFocus(page);

  const code = page.getByRole('textbox', {name: 'Source of cell answer', exact: true});
  await tabTo(page, code);
  await expect(code).toHaveAccessibleDescription(/Escape, then Tab/);
  await expect(page.getByText('Escape, then Tab to leave the editor.').first()).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(code).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await expect(code).not.toBeFocused();
  await expectVisibleFocus(page);

  await tabTo(page, page.getByRole('button', {name: 'Edit text of cell notes', exact: true}));
  await page.keyboard.press('Enter');
  const prose = page.getByRole('textbox', {name: 'Source of cell notes', exact: true});
  await expect(prose).toBeFocused();
  await expect(prose).toHaveAccessibleDescription(/Escape, then Tab/);
  await expectVisibleFocus(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await expect(prose).not.toBeFocused();
  await expectVisibleFocus(page);

  await page.setViewportSize({width: 390, height: 844});
  await tabTo(page, sidebarToggle, 'backward');
  await page.keyboard.press('Enter');
  await expect(sidebar).toBeVisible();
  await tabTo(page, sidebar.getByRole('button', {name: 'Settings', exact: true}));
  await page.keyboard.press('Enter');
  const settings = page.getByRole('dialog', {name: 'Settings', exact: true});
  await expect(settings).toBeVisible();
  await expectVisibleFocus(page);
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expectVisibleFocus(page);
});

test('Tab enters long read-only source in both directions without moving the reader', async ({page}) => {
  await page.setViewportSize({width: 1100, height: 850});
  const source = [
    `// ${'A horizontally scrollable line. '.repeat(80)}`,
    ...Array.from({length: 100}, (_, index) => `// Line ${index + 1}.`),
    'export const answer = 42;'
  ].join('\n');
  const notebook = `---\ntyperion: 1\ntitle: Long code\nsummary: ""\n---\n\n\`\`\`ts {#long read="code"}\n${source}\n\`\`\`\n\n\`\`\`html {for=long}\n<div></div>\n\`\`\`\n\n<!-- cell after -->\n[After code](https://example.com)\n`;
  await openNotebookText(page, 'long-code.typerion.md', notebook);
  const edit = page.getByRole('radio', {name: 'Edit', exact: true});
  await tabTo(page, edit);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(page.getByRole('radio', {name: 'Preview', exact: true})).toBeChecked();
  const language = page.getByRole('radio', {name: 'TS', exact: true});
  await tabTo(page, language);
  const block = page.getByRole('group', {name: 'TypeScript source', exact: true});
  const before = await page.evaluate(() => scrollY);
  await page.keyboard.press('Tab');
  await expect(block).toBeFocused();
  await expectVisibleFocus(page);
  expect(await page.evaluate(() => scrollY)).toBe(before);
  await expect(block).toHaveCSS('outline-offset', '-2px');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => block.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => scrollY)).toBe(before);
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', {name: 'After code', exact: true})).toBeFocused();
  const after = await page.evaluate(() => scrollY);
  await page.keyboard.press('Shift+Tab');
  await expect(block).toBeFocused();
  await expectVisibleFocus(page);
  expect(await page.evaluate(() => scrollY)).toBe(after);
  await page.keyboard.press('Shift+Tab');
  await expect(language).toBeFocused();
});

/*
 * Helpers.
 */

/** @sideEffect Follows native Tab order without programmatically focusing a target. */
async function tabTo(
  page: Page,
  target: Locator,
  direction: 'forward' | 'backward' = 'forward'
): Promise<void> {
  const key = direction === 'forward' ? 'Tab' : 'Shift+Tab';
  for (let attempt = 0; attempt < TAB_LIMIT; attempt += 1) {
    if (await target.evaluate(element => element === document.activeElement)) {
      await expectVisibleFocus(page);
      return;
    }
    if (await page.locator('.cm-content:focus').count()) {
      await page.keyboard.press('Escape');
    }
    await page.keyboard.press(key);
    await expectVisibleFocus(page);
    expect(attempt, 'The target must remain reachable by native Tab order').toBeLessThan(TAB_LIMIT - 1);
  }
}

/** Waits for the actual focused control's ring, including a radio's label and an editor's frame. */
async function expectVisibleFocus(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || active === document.body) {
          return false;
        }
        const face =
          active.closest<HTMLElement>('[data-cell-editor], label:has(input:focus-visible)') ?? active;
        const style = getComputedStyle(face);
        const box = face.getBoundingClientRect();
        return (
          style.outlineStyle === 'solid' &&
          Number.parseFloat(style.outlineWidth) > 0 &&
          face.checkVisibility() &&
          box.width > 0 &&
          box.height > 0
        );
      })
    )
    .toBe(true);
}
