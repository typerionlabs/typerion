import {writeFile} from 'node:fs/promises';

import type {Locator} from '@playwright/test';

import {
  CELL_HEADER_CAP_PX,
  expectCentred,
  expectSharedBaseline,
  INK_DEVICE_SCALE,
  readInk
} from './inkCenter.fixture.ts';
import type {Ink} from './inkCenter.fixture.ts';
import {gotoHydrated} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const DESKTOP_WIDTH = 1280;
const PHONE_WIDTH = 320;
const VIEWPORT_HEIGHT = 900;
const READY_MS = 60_000;
const NOTEBOOK = `---
typerion: 1
title: Header
summary: A header keeps its line while its name and status change.
---

\`\`\`ts {#config}
export const count = 1;
\`\`\`

\`\`\`ts {#intro}
export const n = 1;
\`\`\`
`;

/*
 * Tests.
 */

test.use({deviceScaleFactor: INK_DEVICE_SCALE});

test('cell-header ink shares a baseline, and rename and status changes keep its anchors still', async ({
  page,
  isMobile
}) => {
  const evidence = new Map<string, unknown>();
  const pointer = isMobile ? 'touch' : 'mouse';
  try {
    await page.setViewportSize({width: isMobile ? PHONE_WIDTH : DESKTOP_WIDTH, height: VIEWPORT_HEIGHT});
    await gotoHydrated(page, '/');
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('main').getByText('Open…', {exact: true}).click();
    const picker = await choosing;
    await picker.setFiles({
      name: 'header.typerion.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(NOTEBOOK)
    });
    await expect(page).toHaveURL(/\/drafts\/[a-z2-7]+\/edit$/);
    const intro = page.getByRole('article', {name: 'Cell intro', exact: true});
    const header = intro.locator('header');
    const run = header.getByRole('button', {name: 'Run cell intro', exact: true});
    await expect(run).toBeEnabled({timeout: READY_MS});
    await activate(run, pointer);
    await expect(header.locator('[role="status"][title]')).toHaveAttribute('title', /^Ran in \d+ ms$/, {
      timeout: READY_MS
    });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(isMobile);

    const status = isMobile
      ? ':scope > [role="status"][title] > [aria-hidden]'
      : ':scope > [role="status"][title] > span:first-child';
    // The status settles a moment after its title, so its mark is waited for before its ink is read.
    await expect(header.locator(status)).toBeVisible();
    const ink: Readonly<Record<string, Ink>> = await readInk(
      header,
      {
        name: 'h2',
        status,
        language: 'abbr',
        exports: 'button[aria-expanded]',
        menu: 'button[aria-label="Actions for cell intro"] svg',
        run: 'button[aria-label="Run cell intro"] svg'
      },
      test.info().outputPath('finished-header.png')
    );
    evidence.set('finishedInk', ink);
    const drawnWords = await readDrawnWords(header, status);
    // A wide header always has room for its status.
    expect(isMobile || drawnWords.includes('status')).toBe(true);
    expectSharedBaseline(ink, drawnWords, CELL_HEADER_CAP_PX);
    expectCentred(ink, ['language', 'exports', 'menu', 'run']);

    const beforeRename = await readAnchors(header, 'intro');
    evidence.set('beforeRename', beforeRename);
    await activate(header.getByRole('button', {name: 'intro', exact: true}), pointer);
    const name = header.getByRole('textbox', {name: 'Cell name', exact: true});
    await expect(name).toBeFocused();
    const duringRename = await readAnchors(header, 'intro');
    evidence.set('duringRename', duringRename);
    expect.soft(duringRename).toEqual(beforeRename);
    await name.press('Escape');
    await expect(name).toHaveCount(0);
    const afterRename = await readAnchors(header, 'intro');
    evidence.set('afterRename', afterRename);
    expect.soft(afterRename).toEqual(beforeRename);

    const config = page.getByRole('article', {name: 'Cell config', exact: true});
    const configHeader = config.locator('header');
    // A Run reaches only its own cell and what it reads, so this cell runs by its own button.
    await activate(configHeader.getByRole('button', {name: 'Run cell config', exact: true}), pointer);
    await expect(configHeader.locator('[role="status"][title]')).toHaveAttribute('title', /^Ran in \d+ ms$/);
    const beforeStatus = await readAnchors(configHeader, 'config');
    const beforeWidth = await readStatusWidth(configHeader, status);
    evidence.set('beforeStatus', {anchors: beforeStatus, width: beforeWidth});
    const source = config.locator('.cm-content[aria-label="Source of cell config"]');
    await activate(source, pointer);
    await source.press('End');
    await source.press('Enter');
    await source.pressSequentially('void 0;');
    await expect(configHeader.locator('[role="status"][title]')).toHaveAttribute('title', /, edited since$/);
    const afterStatus = await readAnchors(configHeader, 'config');
    const afterWidth = await readStatusWidth(configHeader, status);
    evidence.set('afterStatus', {anchors: afterStatus, width: afterWidth});
    expect.soft(afterWidth).not.toBe(beforeWidth);
    expect.soft(afterStatus).toEqual(beforeStatus);

    const editedInk = await readInk(
      configHeader,
      {
        name: 'h2',
        status,
        language: 'abbr',
        menu: 'button[aria-label="Actions for cell config"] svg',
        run: 'button[aria-label="Run cell config"] svg'
      },
      test.info().outputPath('edited-header.png')
    );
    evidence.set('editedInk', editedInk);
    expectSharedBaseline(editedInk, await readDrawnWords(configHeader, status), CELL_HEADER_CAP_PX);
    expectCentred(editedInk, ['language', 'menu', 'run']);
  } finally {
    await writeFile(
      test.info().outputPath('header-geometry.json'),
      JSON.stringify(Object.fromEntries(evidence), undefined, 2)
    );
  }
});

/*
 * Helpers.
 */

/**
 * The header words that are drawn. A narrow header drops a status part too wide for its line, such as
 * a timing that grew a digit on a busy machine, so the status counts only while a part is on that line.
 */
async function readDrawnWords(header: Locator, status: string): Promise<readonly string[]> {
  const isStatusDrawn = await header.locator(status).evaluate(line => {
    const lineBottom = line.getBoundingClientRect().bottom;
    return Array.from(line.children).some(
      part => part.textContent !== '' && part.getBoundingClientRect().top < lineBottom - 1
    );
  });
  return isStatusDrawn ? ['name', 'status'] : ['name'];
}

/** @sideEffect Activates the control through the screen's native pointer. */
async function activate(control: Locator, pointer: 'touch' | 'mouse'): Promise<void> {
  if (pointer === 'touch') {
    await control.tap();
    return;
  }
  await control.click();
}

/** Reads positions within the header, so a browser scrolling to the focused field is not layout drift. */
async function readAnchors(header: Locator, cellName: string) {
  return header.evaluate((element, name) => {
    const row = element.getBoundingClientRect();
    const parts = {
      language: 'abbr',
      menu: `button[aria-label="Actions for cell ${name}"]`,
      run: `button[aria-label="Run cell ${name}"]`
    };
    const anchors = Object.fromEntries(
      Object.entries(parts).map(([part, selector]) => {
        const target = element.querySelector(selector);
        if (target === null) {
          throw new Error(`The header has no ${part}.`);
        }
        const box = target.getBoundingClientRect();
        return [
          part,
          {left: box.left - row.left, top: box.top - row.top, width: box.width, height: box.height}
        ];
      })
    );
    return {height: row.height, anchors};
  }, cellName);
}

/** The drawn status text's width, excluding a part folded out of its visible line. */
async function readStatusWidth(header: Locator, selector: string): Promise<number> {
  return header.locator(selector).evaluate(line => {
    const bottom = line.getBoundingClientRect().bottom;
    return [...line.children]
      .filter(part => part.textContent !== '' && part.getBoundingClientRect().top < bottom)
      .reduce((width, part) => width + part.getBoundingClientRect().width, 0);
  });
}
