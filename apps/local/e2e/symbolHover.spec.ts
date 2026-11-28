import type {Page} from '@playwright/test';

import {gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const NOTEBOOK = `---
typerion: 1
title: Symbol navigation
---

\`\`\`ts {#config}
/** How fast, in metres a second. */
export const speed = 3;
\`\`\`

\`\`\`ts {#use}
import {speed} from 'cell:config';
export const doubled = speed * 2;
Math.PI;
\`\`\`
`;

const DOCS = '.cm-typerion-docs';
const POINTER_DOCS = '.cm-tooltip-hover .cm-typerion-docs';
const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test('symbol commands work through the hover and preserve native editor behavior', async ({
  page,
  isMobile
}) => {
  if (isMobile) {
    await checkTouchActions(page);
    return;
  }
  await checkPointerActions(page);
  await checkNativeBehavior(page);
});

/*
 * Helpers.
 */

/** @sideEffect Exercises selectable documentation and each pointer command. */
async function checkPointerActions(page: Page): Promise<void> {
  await openNotebook(page);
  await hoverSymbol(page);
  const docs = page.locator(POINTER_DOCS);
  await expect(docs).toContainText('How fast, in metres a second.');
  await expect(docs.getByRole('button')).toHaveText([
    'Go to definitionF12',
    /Find references.*F12/,
    'Rename…F2'
  ]);
  await expect(docs.getByRole('button', {name: 'Find references', exact: true})).toHaveAttribute(
    'aria-keyshortcuts',
    'Shift+F12'
  );

  const prose = docs.locator('p');
  const box = await prose.boundingBox();
  if (box === null) {
    throw new Error('Hover documentation must be placed.');
  }
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, {steps: 10});
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toContain('How fast');

  await docs.getByRole('button', {name: 'Go to definition', exact: true}).click();
  await expect(sourceOf(page, 'config')).toBeFocused();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('speed');
  await hoverSymbol(page);
  await docs.getByRole('button', {name: 'Find references', exact: true}).click();
  const references = page.getByRole('dialog', {name: '3 references to speed', exact: true});
  await expect(references.getByRole('button', {name: /^config, line 2:/})).toBeVisible();
  await expect(references.getByRole('button', {name: /^use, line/})).toHaveCount(2);
  await page.keyboard.press('Escape');
  await hoverSymbol(page);
  await docs.getByRole('button', {name: 'Rename…', exact: true}).click();
  const rename = page.getByRole('textbox', {name: 'Rename speed to'});
  await expect(rename).toBeFocused();
  await rename.fill('pace');
  await rename.press('Enter');
  await expect(sourceOf(page, 'config')).toContainText('export const pace = 3;');
  await expect(sourceOf(page, 'use')).toContainText('doubled = pace * 2');
}

/** @sideEffect Exercises native dismissal, navigation, keys and context-menu handling. */
async function checkNativeBehavior(page: Page): Promise<void> {
  await openNotebook(page);
  await hoverSymbol(page);
  await page.mouse.move(5, 5);
  await expect(page.locator(POINTER_DOCS)).toHaveCount(0);

  const at = await symbolPoint(page, 'use', 'speed');
  await page.mouse.click(at.x, at.y);
  await page.mouse.move(5, 5);
  await page.keyboard.press('F12');
  await expect(sourceOf(page, 'config')).toBeFocused();
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press('Shift+F12');
  await expect(page.getByRole('dialog', {name: '3 references to speed', exact: true})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('F2');
  await expect(page.getByRole('textbox', {name: 'Rename speed to'})).toBeFocused();
  await page.keyboard.press('Escape');
  await page.mouse.move(5, 5);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('ControlOrMeta+i');
  const docs = page.locator(DOCS);
  await expect(docs.getByRole('button', {name: 'Rename…', exact: true})).toBeVisible();
  await docs.focus();
  await page.keyboard.press('Escape');
  await expect(docs).toHaveCount(0);

  await page.keyboard.down('ControlOrMeta');
  await page.mouse.click(at.x, at.y);
  await page.keyboard.up('ControlOrMeta');
  await expect(sourceOf(page, 'config')).toBeFocused();

  await page.evaluate(() => {
    document.addEventListener(
      'contextmenu',
      event => {
        queueMicrotask(() =>
          document.documentElement.setAttribute('data-context-menu-cancelled', String(event.defaultPrevented))
        );
      },
      {once: true}
    );
  });
  await sourceOf(page, 'use').click({button: 'right'});
  await expect(page.locator('html')).toHaveAttribute('data-context-menu-cancelled', 'false');
  await page.keyboard.press('Escape');

  const builtin = await symbolPoint(page, 'use', 'PI');
  await page.mouse.move(builtin.x, builtin.y);
  await expect(page.locator(POINTER_DOCS)).toContainText('PI');
  await expect(page.locator(POINTER_DOCS).getByRole('button')).toHaveCount(0);
}

/** @sideEffect Exercises word selection and commands with a coarse pointer. */
async function checkTouchActions(page: Page): Promise<void> {
  await openNotebook(page);
  await selectTouchSymbol(page);
  const docs = page.locator(DOCS);
  await expect(docs.getByRole('button')).toHaveCount(3);
  for (const action of await docs.getByRole('button').all()) {
    expect((await action.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  }
  await docs.getByRole('button', {name: 'Go to definition', exact: true}).tap();
  await expect(sourceOf(page, 'config')).toBeFocused();
  await selectTouchSymbol(page);
  await docs.getByRole('button', {name: 'Find references', exact: true}).tap();
  await expect(page.getByRole('dialog', {name: '3 references to speed', exact: true})).toBeVisible();
  await page.keyboard.press('Escape');
  await selectTouchSymbol(page);
  await docs.getByRole('button', {name: 'Rename…', exact: true}).tap();
  const rename = page.getByRole('textbox', {name: 'Rename speed to'});
  await rename.fill('pace');
  await rename.press('Enter');
  await expect(sourceOf(page, 'config')).toContainText('export const pace = 3;');
}

/**
 * A touch selection has no resting mouse to open a second tooltip.
 * @sideEffect Selects a word and moves the emulated pointer off the code.
 */
async function selectTouchSymbol(page: Page): Promise<void> {
  const at = await symbolPoint(page, 'use', 'speed');
  await page.mouse.dblclick(at.x, at.y);
  await page.mouse.move(5, 5);
}

function sourceOf(page: Page, cellName: string) {
  return page.locator(`.cm-content[aria-label="Source of cell ${cellName}"]`);
}

/** @sideEffect Opens a checked notebook with a shared value and a language-only symbol. */
async function openNotebook(page: Page): Promise<void> {
  await gotoHydrated(page, '/');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('main').getByText('Open…', {exact: true}).click();
  await (
    await choosing
  ).setFiles({name: 'symbols.typerion.md', mimeType: 'text/markdown', buffer: Buffer.from(NOTEBOOK)});
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
  ).toBeVisible();
  await expect(sourceOf(page, 'use')).toContainText('doubled = speed * 2');
}

/** @sideEffect Moves to the symbol and waits for CodeMirror's placed hover. */
async function hoverSymbol(page: Page): Promise<void> {
  await page.mouse.move(5, 5);
  const at = await symbolPoint(page, 'use', 'speed');
  await page.mouse.move(at.x, at.y);
  await expect(page.locator(POINTER_DOCS)).toBeInViewport();
}

/** @sideEffect Scrolls source into view and reads the browser's native symbol bounds. */
async function symbolPoint(page: Page, cellName: string, word: string): Promise<{x: number; y: number}> {
  const source = sourceOf(page, cellName);
  await source.scrollIntoViewIfNeeded();
  return source.evaluate((content, wanted) => {
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const index = (node.textContent ?? '').indexOf(wanted);
      if (index === -1) {
        continue;
      }
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + wanted.length);
      const box = range.getBoundingClientRect();
      return {x: box.x + box.width / 2, y: box.y + box.height / 2};
    }
    throw new Error(`Missing symbol ${wanted}.`);
  }, word);
}
